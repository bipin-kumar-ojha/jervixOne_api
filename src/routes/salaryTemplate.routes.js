import express from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { requirePermission } from "../middlewares/rbac.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import { PERMISSIONS } from "../constants/permissions.js";
import { createValidation, duplicateValidation, idValidation, listValidation, statusValidation, updateValidation } from "../validators/salaryTemplate.validator.js";
import * as controller from "../controllers/salaryTemplate.controller.js";

const router = express.Router(); router.use(authMiddleware);
router.get("/options", requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_VIEW), controller.options);
router.post("/", requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_CREATE), ...createValidation, validateRequest, controller.create);
router.get("/", requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_VIEW), ...listValidation, validateRequest, controller.list);
router.get("/:id", requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_VIEW), idValidation, validateRequest, controller.getOne);
router.patch("/:id/status", requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_STATUS_UPDATE), idValidation, ...statusValidation, validateRequest, controller.updateStatus);
router.post("/:id/duplicate", requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_CREATE), idValidation, ...duplicateValidation, validateRequest, controller.duplicate);
router.patch("/:id", requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_UPDATE), idValidation, ...updateValidation, validateRequest, controller.update);
export default router;
