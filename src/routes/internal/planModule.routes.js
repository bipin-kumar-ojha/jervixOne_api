import express from "express";
import { body, param } from "express-validator";
import { internalAuthMiddleware } from "../../middlewares/internal/internalAuthToken.middleware.js";
import { requireInternalAdmin } from "../../middlewares/internal/internalAuth.middleware.js";
import { requireInternalPermission } from "../../middlewares/internal/internalPermission.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import { INTERNAL_PERMISSIONS as P } from "../../constants/internalPermissions.js";
import {
  getPlanModules,
  assignPlanModule,
  updatePlanModule,
  removePlanModule,
  bulkUpdatePlanModules,
} from "../../controllers/internal/planModule.controller.js";

const router = express.Router({ mergeParams: true });

router.use(internalAuthMiddleware, requireInternalAdmin);

router.get(
  "/:planId/modules",
  requireInternalPermission(P.PLAN_MODULE_VIEW),
  param("planId").isMongoId().withMessage("Valid plan ID required"),
  validateRequest,
  getPlanModules
);

router.post(
  "/:planId/modules",
  requireInternalPermission(P.PLAN_MODULE_UPDATE),
  [
    param("planId").isMongoId().withMessage("Valid plan ID required"),
    body("enabled").optional().isBoolean().toBoolean(),
  ],
  validateRequest,
  assignPlanModule
);

router.put(
  "/:planId/modules",
  requireInternalPermission(P.PLAN_MODULE_UPDATE),
  [
    param("planId").isMongoId().withMessage("Valid plan ID required"),
    body("modules").isArray({ min: 1 }).withMessage("modules must be a non-empty array"),
  ],
  validateRequest,
  bulkUpdatePlanModules
);

router.put(
  "/:planId/modules/:moduleId",
  requireInternalPermission(P.PLAN_MODULE_UPDATE),
  [
    param("planId").isMongoId().withMessage("Valid plan ID required"),
    body("enabled").isBoolean().withMessage("enabled boolean is required"),
  ],
  validateRequest,
  updatePlanModule
);

router.delete(
  "/:planId/modules/:moduleId",
  requireInternalPermission(P.PLAN_MODULE_UPDATE),
  param("planId").isMongoId().withMessage("Valid plan ID required"),
  validateRequest,
  removePlanModule
);

export default router;
