import express from "express";
import {
  createEmployee,
  getEmployees,
  deleteEmployee,
  updateEmployee,
  getEmployeeById,
  updateEmployeeStatus,
} from "../controllers/employee.controller.js";

import { authMiddleware } from "../middlewares/auth.middleware.js";
import { requirePermission } from "../middlewares/rbac.middleware.js";
import upload from "../middlewares/upload.middleware.js";
import { PERMISSIONS } from "../constants/permissions.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import { validateEmployeeCreate, validateEmployeeId, validateEmployeeList, validateEmployeeStatus, validateEmployeeUpdate } from "../middlewares/employeeValidation.middleware.js";
import { subscriptionAccessMiddleware } from "../middlewares/subscriptionAccess.middleware.js";
import { checkSubscriptionLimit } from "../middlewares/subscriptionLimit.middleware.js";

const router = express.Router();

router.post(
  "/",
  authMiddleware,
  subscriptionAccessMiddleware,
  checkSubscriptionLimit("employees"),
  requirePermission(PERMISSIONS.EMPLOYEE_CREATE),
  upload.single("profileImage"),
  validateEmployeeCreate,
  validateRequest,
  createEmployee
);

router.put(
  "/:id",
  authMiddleware,
  requirePermission(PERMISSIONS.EMPLOYEE_UPDATE),
  upload.single("profileImage"),
  validateEmployeeUpdate,
  validateRequest,
  updateEmployee
);

router.patch(
  "/:id",
  authMiddleware,
  requirePermission(PERMISSIONS.EMPLOYEE_UPDATE),
  upload.single("profileImage"),
  validateEmployeeUpdate,
  validateRequest,
  updateEmployee
);

router.patch(
  "/:id/status",
  authMiddleware,
  requirePermission(PERMISSIONS.EMPLOYEE_STATUS_UPDATE),
  validateEmployeeStatus,
  validateRequest,
  updateEmployeeStatus
);

router.get(
  "/",
  authMiddleware,
  requirePermission(PERMISSIONS.EMPLOYEE_VIEW),
  validateEmployeeList,
  validateRequest,
  getEmployees
);

router.get(
  "/:id",
  authMiddleware,
  requirePermission(PERMISSIONS.EMPLOYEE_VIEW),
  validateEmployeeId,
  validateRequest,
  getEmployeeById
);

router.delete(
  "/:id",
  authMiddleware,
  requirePermission(PERMISSIONS.EMPLOYEE_DELETE),
  validateEmployeeId,
  validateRequest,
  deleteEmployee
);

export default router;
