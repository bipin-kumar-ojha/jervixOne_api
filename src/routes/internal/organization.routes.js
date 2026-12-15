import express from "express";
import { body, param, query } from "express-validator";
import { internalAuthMiddleware } from "../../middlewares/internal/internalAuthToken.middleware.js";
import { requireInternalAdmin } from "../../middlewares/internal/internalAuth.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import {
  createOrganization,
  getOrganization,
  listOrganizations,
  activateOrganization, suspendOrganization, reactivateOrganization, updateLimits, updateFeatures,
} from "../../controllers/internal/organization.controller.js";
import {
  organizationModules,
  updateOrganizationModule,
  resetOrganizationModule,
  bulkUpdateOrganizationModules,
} from "../../controllers/internal/module.controller.js";
import { requireInternalPermission } from "../../middlewares/internal/internalPermission.middleware.js";
import { INTERNAL_PERMISSIONS as P } from "../../constants/internalPermissions.js";

const router = express.Router();

router.use(internalAuthMiddleware, requireInternalAdmin);

router.post(
  "/",
  requireInternalPermission(P.ORGANIZATION_ACTIVATE),
  body("orgName").isString().trim().isLength({ min: 2, max: 150 }),
  body("adminName").isString().trim().isLength({ min: 2, max: 150 }),
  body("adminEmail").isEmail().normalizeEmail(),
  body("adminPassword").isLength({ min: 8 }).withMessage("Password must be at least 8 characters"),
  body("plan").optional().isIn(["free", "pro", "enterprise"]),
  body("subscriptionKey").optional().isString().trim().isLength({ min: 1, max: 100 }),
  validateRequest,
  createOrganization,
);

router.get(
  "/",
  requireInternalPermission(P.ORGANIZATION_VIEW),
  query("page").optional().isInt({ min: 1 }).toInt(),
  query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
  query("search").optional().isString().trim().isLength({ max: 150 }),
  query("status").optional().isIn(["active", "inactive", "expired"]),
  query("plan").optional().isIn(["free", "pro", "enterprise"]),
  validateRequest,
  listOrganizations,
);
router.patch("/:organizationId/activate", requireInternalPermission(P.ORGANIZATION_ACTIVATE), activateOrganization);
router.patch("/:organizationId/suspend", requireInternalPermission(P.ORGANIZATION_SUSPEND), suspendOrganization);
router.patch("/:organizationId/reactivate", requireInternalPermission(P.ORGANIZATION_REACTIVATE), reactivateOrganization);
router.patch("/:organizationId/limits", requireInternalPermission(P.ORGANIZATION_UPDATE_LIMITS), updateLimits);
router.patch("/:organizationId/features", requireInternalPermission(P.ORGANIZATION_UPDATE_LIMITS), updateFeatures);

router.get(
  "/:organizationId",
  requireInternalPermission(P.ORGANIZATION_VIEW),
  param("organizationId").isMongoId().withMessage("Valid organization ID required"),
  validateRequest,
  getOrganization,
);

// Organization Module Override Subroutes
router.get(
  "/:organizationId/modules",
  requireInternalPermission(P.ORGANIZATION_MODULE_VIEW),
  param("organizationId").isMongoId().withMessage("Valid organization ID required"),
  validateRequest,
  organizationModules,
);

router.put(
  "/:organizationId/modules",
  requireInternalPermission(P.ORGANIZATION_MODULE_UPDATE),
  [
    param("organizationId").isMongoId().withMessage("Valid organization ID required"),
    body("modules").isArray({ min: 1, max: 100 }).withMessage("modules must be an array"),
    body("modules.*.enabled").isBoolean().withMessage("enabled must be a boolean"),
  ],
  validateRequest,
  bulkUpdateOrganizationModules,
);

router.put(
  "/:organizationId/modules/:moduleId",
  requireInternalPermission(P.ORGANIZATION_MODULE_UPDATE),
  [
    param("organizationId").isMongoId().withMessage("Valid organization ID required"),
    body("enabled").isBoolean().withMessage("enabled must be a boolean"),
    body("reason").optional().isString().trim().isLength({ max: 500 }),
    body("expiresAt").optional({ nullable: true }).isISO8601().toDate(),
  ],
  validateRequest,
  updateOrganizationModule,
);

router.delete(
  "/:organizationId/modules/:moduleId",
  requireInternalPermission(P.ORGANIZATION_MODULE_UPDATE),
  param("organizationId").isMongoId().withMessage("Valid organization ID required"),
  validateRequest,
  resetOrganizationModule,
);

export default router;

