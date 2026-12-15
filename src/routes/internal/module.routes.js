import express from "express";
import { body, param, query } from "express-validator";
import { internalAuthMiddleware } from "../../middlewares/internal/internalAuthToken.middleware.js";
import { requireInternalAdmin } from "../../middlewares/internal/internalAuth.middleware.js";
import { requireInternalPermission } from "../../middlewares/internal/internalPermission.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import { INTERNAL_PERMISSIONS as P } from "../../constants/internalPermissions.js";
import {
  createModule,
  listModules,
  getModule,
  updateModule,
  updateModuleStatus,
  deleteModule,
  organizationModules,
  updateOrganizationModule,
  resetOrganizationModule,
  bulkUpdateOrganizationModules,
} from "../../controllers/internal/module.controller.js";

const router = express.Router();

// Apply internal authentication and admin checks to all routes
router.use(internalAuthMiddleware, requireInternalAdmin);

// Module CRUD endpoints
router.post(
  "/",
  requireInternalPermission(P.MODULE_CREATE),
  [
    body("name").isString().trim().isLength({ min: 2, max: 100 }).withMessage("Name must be between 2 and 100 characters"),
    body("moduleCode").isString().trim().isLength({ min: 2, max: 50 }).matches(/^[A-Za-z0-9_]+$/).withMessage("Module code must be alphanumeric with underscores"),
    body("route").isString().trim().notEmpty().withMessage("Route is required"),
    body("description").optional().isString().trim().isLength({ max: 1000 }),
    body("icon").optional().isString().trim(),
    body("category").optional().isString().trim(),
    body("placement").optional().isIn(["sidebar", "workspace", "settings"]).withMessage("Invalid placement. Allowed: sidebar, workspace, settings"),
    body("status").optional().isIn(["active", "inactive", "coming_soon", "deprecated"]).withMessage("Invalid status"),
    body("displayOrder").optional().isInt({ min: 0 }).toInt(),
    body("isCore").optional().isBoolean().toBoolean(),
    body("isPremium").optional().isBoolean().toBoolean(),
  ],
  validateRequest,
  createModule
);

router.get(
  "/",
  requireInternalPermission(P.MODULE_VIEW),
  [
    query("page").optional().isInt({ min: 1 }).toInt(),
    query("limit").optional().isInt({ min: 1, max: 100 }).toInt(),
    query("search").optional().isString().trim(),
    query("status").optional().isIn(["active", "inactive", "coming_soon", "deprecated"]),
    query("category").optional().isString().trim(),
    query("placement").optional().isIn(["sidebar", "workspace", "settings"]),
  ],
  validateRequest,
  listModules
);


// Organization module override routes (placed before /:id parameter)
router.get(
  "/organizations/:organizationId",
  requireInternalPermission(P.ORGANIZATION_MODULE_VIEW),
  param("organizationId").isMongoId().withMessage("Valid organization ID required"),
  validateRequest,
  organizationModules
);

router.put(
  "/organizations/:organizationId",
  requireInternalPermission(P.ORGANIZATION_MODULE_UPDATE),
  [
    param("organizationId").isMongoId().withMessage("Valid organization ID required"),
    body("modules").isArray({ min: 1, max: 100 }).withMessage("modules must be an array"),
    body("modules.*.enabled").isBoolean().withMessage("enabled must be a boolean"),
  ],
  validateRequest,
  bulkUpdateOrganizationModules
);

router.put(
  "/organizations/:organizationId/:moduleId",
  requireInternalPermission(P.ORGANIZATION_MODULE_UPDATE),
  [
    param("organizationId").isMongoId().withMessage("Valid organization ID required"),
    body("enabled").isBoolean().withMessage("enabled must be a boolean"),
    body("reason").optional().isString().trim().isLength({ max: 500 }),
    body("expiresAt").optional({ nullable: true }).isISO8601().toDate(),
  ],
  validateRequest,
  updateOrganizationModule
);

router.delete(
  "/organizations/:organizationId/:moduleId",
  requireInternalPermission(P.ORGANIZATION_MODULE_UPDATE),
  param("organizationId").isMongoId().withMessage("Valid organization ID required"),
  validateRequest,
  resetOrganizationModule
);

// Single Module Operations
router.get(
  "/:id",
  requireInternalPermission(P.MODULE_VIEW),
  getModule
);

router.put(
  "/:id",
  requireInternalPermission(P.MODULE_UPDATE),
  [
    body("name").optional().isString().trim().isLength({ min: 2, max: 100 }),
    body("route").optional().isString().trim().notEmpty(),
    body("description").optional().isString().trim().isLength({ max: 1000 }),
    body("icon").optional().isString().trim(),
    body("category").optional().isString().trim(),
    body("placement").optional().isIn(["sidebar", "workspace", "settings"]).withMessage("Invalid placement. Allowed: sidebar, workspace, settings"),
    body("status").optional().isIn(["active", "inactive", "coming_soon", "deprecated"]),
    body("displayOrder").optional().isInt({ min: 0 }).toInt(),
    body("isCore").optional().isBoolean().toBoolean(),
    body("isPremium").optional().isBoolean().toBoolean(),
  ],
  validateRequest,
  updateModule
);


router.patch(
  "/:id/status",
  requireInternalPermission(P.MODULE_STATUS_UPDATE),
  [
    body("status").isIn(["active", "inactive", "coming_soon", "deprecated"]).withMessage("Invalid status"),
  ],
  validateRequest,
  updateModuleStatus
);

router.delete(
  "/:id",
  requireInternalPermission(P.MODULE_DELETE),
  deleteModule
);

export default router;
