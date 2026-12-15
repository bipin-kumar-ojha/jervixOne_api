import express from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { requirePermission } from "../middlewares/rbac.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import { PERMISSIONS } from "../constants/permissions.js";
import { componentBodyValidation, componentIdValidation, listValidation, optionsValidation, statusValidation } from "../validators/salaryComponent.validator.js";
import * as controller from "../controllers/salaryComponent.controller.js";

const router = express.Router();
router.use(authMiddleware);
router.post("/setup", requirePermission(PERMISSIONS.PAYROLL_SALARY_COMPONENT_SETUP), controller.setup);
router.get("/options", requirePermission(PERMISSIONS.PAYROLL_SALARY_COMPONENT_VIEW), ...optionsValidation, validateRequest, controller.options);
router.post("/", requirePermission(PERMISSIONS.PAYROLL_SALARY_COMPONENT_CREATE), ...componentBodyValidation(), validateRequest, controller.create);
router.get("/", requirePermission(PERMISSIONS.PAYROLL_SALARY_COMPONENT_VIEW), ...listValidation, validateRequest, controller.list);
router.get("/:id", requirePermission(PERMISSIONS.PAYROLL_SALARY_COMPONENT_VIEW), componentIdValidation, validateRequest, controller.getOne);
router.patch("/:id/status", requirePermission(PERMISSIONS.PAYROLL_SALARY_COMPONENT_STATUS_UPDATE), componentIdValidation, ...statusValidation, validateRequest, controller.updateStatus);
router.patch("/:id", requirePermission(PERMISSIONS.PAYROLL_SALARY_COMPONENT_UPDATE), componentIdValidation, ...componentBodyValidation(true), validateRequest, controller.update);
export default router;

