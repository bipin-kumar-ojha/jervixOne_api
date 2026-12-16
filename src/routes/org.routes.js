import express from "express";
import { body, param, query } from "express-validator";
import {
  registerOrganization,
  activateOrganization,
  getMyOrganization,
  getAllOrganizations,
} from "../controllers/org.controller.js";
import { authMiddleware, requireWebsiteAdmin } from "../middlewares/auth.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import { requireAnyPermission, requirePermission } from "../middlewares/rbac.middleware.js";
import { companyAssetUpload } from "../middlewares/companyAssetUpload.middleware.js";
import { PERMISSIONS } from "../constants/permissions.js";
import { COMPANY_SIZES, GST_PATTERN, LOCATION_CODE_PATTERN, PAN_PATTERN, isIanaTimezone } from "../utils/companyProfile.util.js";
import * as company from "../controllers/companyProfile.controller.js";
import { companyUploadRateLimiter } from "../middlewares/rateLimit.middleware.js";
import { requireOrganizationModule } from "../middlewares/moduleAccess.middleware.js";
import { myModules } from "../controllers/module.controller.js";
import { isValidMobileNumber } from "../utils/mobile.util.js";

const router = express.Router();

// ── Public: No login needed ──────────────
router.post(
  "/register",
  [
    body("orgName").notEmpty().withMessage("Organization name is required"),
    body("adminName").notEmpty().withMessage("Admin name is required"),
    body("adminEmail").isEmail().withMessage("Valid email required"),
    body("adminMobile")
      .isString()
      .withMessage("Admin mobile number is required")
      .bail()
      .trim()
      .notEmpty()
      .withMessage("Admin mobile number is required")
      .bail()
      .custom((value) => {
        if (!isValidMobileNumber(value)) {
          throw new Error(
            "Valid mobile number is required (7 to 15 digits; only digits, spaces, -, (, ), and optional leading + allowed)"
          );
        }
        return true;
      }),
    body("adminPassword")
      .isLength({ min: 8 })
      .withMessage("Password must be at least 8 characters"),
  ],
  validateRequest,
  registerOrganization
);

// ── Protected: Must be logged in ─────────
router.post(
  "/activate",
  authMiddleware,
  [body("code").notEmpty().withMessage("Activation code is required")],
  validateRequest,
  activateOrganization
);

router.get("/modules", authMiddleware, myModules);
router.get("/all", authMiddleware, requireWebsiteAdmin, getAllOrganizations);

const unknownFields = (allowed, patch = false) => body().custom((payload) => {
  const unknown = Object.keys(payload).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`Unknown fields: ${unknown.join(", ")}`);
  if (patch && !Object.keys(payload).length) throw new Error("At least one field must be supplied.");
  return true;
});
const optionalUrl = (field) => body(field).optional({ values: "falsy" }).isURL({ protocols: ["http", "https"], require_protocol: true }).withMessage(`${field} must be a valid HTTP or HTTPS URL.`);
const upload = (kind) => (req, res, next) => companyAssetUpload(kind)(req, res, (error) => error ? next(error) : next());
const profileFields = ["name", "displayName", "legalName", "industry", "companySize", "foundedYear", "description", "businessEmail", "phone", "website", "linkedIn"];
const locationFields = ["name", "code", "addressLine1", "addressLine2", "city", "state", "postalCode", "country", "phone", "email", "timezone", "latitude", "longitude", "isHeadOffice", "status"];
const locationRules = (patch = false) => [
  unknownFields(locationFields, patch),
  body("name")[patch ? "optional" : "exists"]().isString().trim().isLength({ min: 2, max: 100 }),
  body("code")[patch ? "optional" : "exists"]().matches(LOCATION_CODE_PATTERN).isLength({ max: 30 }),
  body("addressLine1")[patch ? "optional" : "exists"]().isString().trim().isLength({ min: 1, max: 200 }),
  body("addressLine2").optional().isString().trim().isLength({ max: 200 }),
  body("city")[patch ? "optional" : "exists"]().isString().trim().isLength({ min: 1, max: 100 }),
  body("state")[patch ? "optional" : "exists"]().isString().trim().isLength({ min: 1, max: 100 }),
  body("postalCode")[patch ? "optional" : "exists"]().isString().trim().isLength({ min: 1, max: 20 }),
  body("country")[patch ? "optional" : "exists"]().isString().trim().isLength({ min: 1, max: 100 }),
  body("phone").optional().isString().trim().isLength({ max: 30 }),
  body("email").optional({ values: "falsy" }).isEmail().normalizeEmail(),
  body("timezone")[patch ? "optional" : "exists"]().custom(isIanaTimezone).withMessage("timezone must be a valid IANA timezone."),
  body("latitude").optional({ nullable: true }).isFloat({ min: -90, max: 90 }).toFloat(),
  body("longitude").optional({ nullable: true }).isFloat({ min: -180, max: 180 }).toFloat(),
  body("isHeadOffice").optional().isBoolean().toBoolean(),
  body("status").optional().isIn(["active", "inactive"]),
];

router.use(authMiddleware, requireOrganizationModule("company_profile"));

router.get("/profile/meta", authMiddleware, requireAnyPermission(PERMISSIONS.COMPANY_PROFILE_VIEW, PERMISSIONS.COMPANY_PROFILE_UPDATE), company.meta);
router.get("/me", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_VIEW), company.getProfile);
router.patch("/me", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_UPDATE), unknownFields(profileFields, true),
  body("name").optional().isString().trim().isLength({ min: 2, max: 150 }), body("displayName").optional().isString().trim().isLength({ max: 100 }),
  body("legalName").optional().isString().trim().isLength({ max: 200 }), body("industry").optional().isString().trim().isLength({ max: 100 }),
  body("companySize").optional({ values: "falsy" }).isIn(COMPANY_SIZES), body("foundedYear").optional({ nullable: true }).isInt({ min: 1800, max: new Date().getUTCFullYear() }).toInt(),
  body("description").optional().isString().trim().isLength({ max: 2000 }), body("businessEmail").optional({ values: "falsy" }).isEmail().normalizeEmail(),
  body("phone").optional().isString().trim().isLength({ max: 30 }), optionalUrl("website"), optionalUrl("linkedIn"), validateRequest, company.updateProfile);
router.patch("/me/legal", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_UPDATE_LEGAL), unknownFields(["registrationNumber", "gstNumber", "panNumber", "legalStructure"], true),
  body("registrationNumber").optional().isString().trim().isLength({ max: 100 }), body("gstNumber").optional({ values: "falsy" }).trim().toUpperCase().matches(GST_PATTERN).withMessage("Invalid Indian GST number."),
  body("panNumber").optional({ values: "falsy" }).trim().toUpperCase().matches(PAN_PATTERN).withMessage("Invalid Indian PAN number."), body("legalStructure").optional().isString().trim().isLength({ max: 100 }), validateRequest, company.updateLegal);
router.patch("/me/branding", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_MANAGE_BRANDING), unknownFields(["primaryColor", "darkColor", "lightColor"], true),
  ...["primaryColor", "darkColor", "lightColor"].map((field) => body(field).optional().matches(/^#[0-9A-Fa-f]{6}$/).withMessage(`${field} must be a six-digit hexadecimal color.`)), validateRequest, company.updateBranding);
router.post("/me/logo", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_MANAGE_BRANDING), companyUploadRateLimiter, upload("logo"), company.uploadLogo);
router.delete("/me/logo", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_MANAGE_BRANDING), company.deleteLogo);
router.post("/me/cover-image", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_MANAGE_BRANDING), companyUploadRateLimiter, upload("cover"), company.uploadCover);
router.delete("/me/cover-image", authMiddleware, requirePermission(PERMISSIONS.COMPANY_PROFILE_MANAGE_BRANDING), company.deleteCover);
router.get("/locations", authMiddleware, requirePermission(PERMISSIONS.LOCATIONS_VIEW), query("status").optional().isIn(["active", "inactive", "all"]), query("page").optional().isInt({ min: 1 }), query("limit").optional().isInt({ min: 1, max: 100 }), query("sort").optional().isIn(["name", "city", "createdAt", "updatedAt"]), query("order").optional().isIn(["asc", "desc"]), validateRequest, company.listLocations);
router.post("/locations", authMiddleware, requirePermission(PERMISSIONS.LOCATIONS_CREATE), ...locationRules(), validateRequest, company.createLocation);
router.get("/locations/:id", authMiddleware, requirePermission(PERMISSIONS.LOCATIONS_VIEW), param("id").isMongoId(), validateRequest, company.getLocation);
router.patch("/locations/:id/status", authMiddleware, requirePermission(PERMISSIONS.LOCATIONS_UPDATE), param("id").isMongoId(), unknownFields(["status"]), body("status").isIn(["active", "inactive"]), validateRequest, company.updateLocationStatus);
router.patch("/locations/:id/head-office", authMiddleware, requirePermission(PERMISSIONS.LOCATIONS_UPDATE), param("id").isMongoId(), unknownFields(["isHeadOffice"]), body("isHeadOffice").equals("true").toBoolean(), validateRequest, company.setHeadOffice);
router.patch("/locations/:id", authMiddleware, requirePermission(PERMISSIONS.LOCATIONS_UPDATE), param("id").isMongoId(), ...locationRules(true), validateRequest, company.updateLocation);
router.delete("/locations/:id", authMiddleware, requirePermission(PERMISSIONS.LOCATIONS_DELETE), param("id").isMongoId(), validateRequest, company.deleteLocation);

export default router;
