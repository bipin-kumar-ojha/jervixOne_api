import express from "express";
import { body, param, query } from "express-validator";
import { authMiddleware, requireWebsiteAdmin } from "../middlewares/auth.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import {
  PARTNERSHIP_TYPES,
  PARTNER_SERVICE_INTERESTS,
  PARTNER_SOURCES,
  PARTNER_STATUSES,
} from "../models/partner.model.js";
import {
  createAdminPartner,
  createPublicPartner,
  getAllPartners,
  getPartners,
  updatePartner,
} from "../controllers/partner.controller.js";

const router = express.Router();

const requiredTrimmedString = (field, label) =>
  body(field)
    .isString()
    .withMessage(`${label} is required`)
    .bail()
    .trim()
    .notEmpty()
    .withMessage(`${label} is required`);

const optionalTrimmedString = (field, label = field) =>
  body(field)
    .optional()
    .isString()
    .withMessage(`${label} must be a string`)
    .trim();

const validServiceInterests = (optional = false) => {
  const chain = optional ? body("serviceInterests").optional() : body("serviceInterests");
  return chain
    .isArray({ min: 1 })
    .withMessage("At least one service interest is required")
    .bail()
    .custom((items) => {
      for (const item of items) {
        if (typeof item !== "string" || !PARTNER_SERVICE_INTERESTS.includes(item.trim())) {
          throw new Error(`Invalid service interest: ${item}`);
        }
      }
      return true;
    });
};

const basePartnerValidation = [
  requiredTrimmedString("companyName", "Company name"),
  requiredTrimmedString("websiteUrl", "Website URL")
    .bail()
    .isURL({ protocols: ["http", "https"], require_protocol: true })
    .withMessage("Website URL must be a valid HTTP or HTTPS URL"),
  requiredTrimmedString("contactName", "Contact name"),
  requiredTrimmedString("role", "Role"),
  requiredTrimmedString("businessEmail", "Business email")
    .bail()
    .isEmail()
    .withMessage("Valid business email is required"),
  requiredTrimmedString("whatsapp", "WhatsApp number"),
  requiredTrimmedString("partnershipType", "Partnership type")
    .bail()
    .isIn(PARTNERSHIP_TYPES)
    .withMessage("Invalid partnership type"),
  validServiceInterests(false),
  optionalTrimmedString("notes", "Notes"),
];

const publicRegisterValidation = [
  ...basePartnerValidation,
  body("ndaAccepted")
    .custom((value) => value === true)
    .withMessage("NDA acceptance is required"),
  optionalTrimmedString("status", "Status"),
  optionalTrimmedString("source", "Source"),
];

const adminOnboardValidation = [
  ...basePartnerValidation,
  body("ndaAccepted")
    .optional()
    .isBoolean({ strict: true })
    .withMessage("ndaAccepted must be a boolean"),
  body("status")
    .optional()
    .isString()
    .withMessage("Invalid partner status")
    .bail()
    .trim()
    .isIn(PARTNER_STATUSES)
    .withMessage("Invalid partner status"),
  body("source")
    .optional()
    .isString()
    .withMessage("Invalid partner source")
    .bail()
    .trim()
    .isIn(PARTNER_SOURCES)
    .withMessage("Invalid partner source"),
  optionalTrimmedString("commissionTerms", "Commission terms"),
  optionalTrimmedString("internalNotes", "Internal notes"),
];

const listPartnersValidation = [
  query("status")
    .optional({ values: "falsy" })
    .trim()
    .isIn(PARTNER_STATUSES)
    .withMessage("Invalid partner status"),
  query("partnershipType")
    .optional({ values: "falsy" })
    .trim()
    .isIn(PARTNERSHIP_TYPES)
    .withMessage("Invalid partnership type"),
  query("search").optional({ values: "falsy" }).isString().trim(),
];

const updatePartnerValidation = [
  param("id").isMongoId().withMessage("Invalid partner ID"),
  body("companyName").optional().isString().withMessage("Company name must be a string").bail().trim().notEmpty().withMessage("Company name cannot be empty"),
  body("websiteUrl")
    .optional()
    .isString()
    .withMessage("Website URL must be a string")
    .bail()
    .trim()
    .isURL({ protocols: ["http", "https"], require_protocol: true })
    .withMessage("Website URL must be a valid HTTP or HTTPS URL"),
  body("contactName").optional().isString().withMessage("Contact name must be a string").bail().trim().notEmpty().withMessage("Contact name cannot be empty"),
  body("role").optional().isString().withMessage("Role must be a string").bail().trim().notEmpty().withMessage("Role cannot be empty"),
  body("businessEmail").optional().isString().withMessage("Business email must be a string").bail().trim().isEmail().withMessage("Valid business email is required"),
  body("whatsapp").optional().isString().withMessage("WhatsApp number must be a string").bail().trim().notEmpty().withMessage("WhatsApp number cannot be empty"),
  body("partnershipType").optional().isString().withMessage("Invalid partnership type").bail().trim().isIn(PARTNERSHIP_TYPES).withMessage("Invalid partnership type"),
  validServiceInterests(true),
  optionalTrimmedString("notes", "Notes"),
  body("ndaAccepted").optional().isBoolean({ strict: true }).withMessage("ndaAccepted must be a boolean"),
  body("status").optional().isString().withMessage("Invalid partner status").bail().trim().isIn(PARTNER_STATUSES).withMessage("Invalid partner status"),
  body("source").optional().isString().withMessage("Invalid partner source").bail().trim().isIn(PARTNER_SOURCES).withMessage("Invalid partner source"),
  optionalTrimmedString("commissionTerms", "Commission terms"),
  optionalTrimmedString("internalNotes", "Internal notes"),
];

router.post(
  "/",
  publicRegisterValidation,
  validateRequest,
  createPublicPartner,
);

router.post(
  "/admin",
  authMiddleware,
  requireWebsiteAdmin,
  adminOnboardValidation,
  validateRequest,
  createAdminPartner,
);

router.get(
  "/all",
  authMiddleware,
  requireWebsiteAdmin,
  listPartnersValidation,
  validateRequest,
  getAllPartners,
);

router.get(
  "/",
  authMiddleware,
  requireWebsiteAdmin,
  listPartnersValidation,
  validateRequest,
  getPartners,
);

router.patch(
  "/:id",
  authMiddleware,
  requireWebsiteAdmin,
  updatePartnerValidation,
  validateRequest,
  updatePartner,
);

export default router;
