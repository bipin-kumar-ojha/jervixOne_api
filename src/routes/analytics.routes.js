import express from "express";
import { body, query } from "express-validator";
import { authMiddleware, requireWebsiteAdmin } from "../middlewares/auth.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import {
  getAnalyticsDashboard,
  getVisitSummary,
  recordPageVisit,
} from "../controllers/analytics.controller.js";

const router = express.Router();

const optionalTrimmedString = (field) =>
  body(field)
    .optional()
    .isString()
    .withMessage(`${field} must be a string`)
    .trim();

const recordVisitValidation = [
  body("path")
    .optional()
    .isString()
    .withMessage("path must be a string")
    .trim(),
  body("visitorId")
    .optional()
    .isString()
    .withMessage("visitorId must be a string")
    .trim(),
  optionalTrimmedString("host"),
  optionalTrimmedString("pageTitle"),
  optionalTrimmedString("sessionId"),
  optionalTrimmedString("browser"),
  optionalTrimmedString("os"),
  optionalTrimmedString("deviceType"),
  optionalTrimmedString("browserLabel"),
  optionalTrimmedString("userAgent"),
  optionalTrimmedString("timezone"),
  optionalTrimmedString("referrer"),
  optionalTrimmedString("screen"),
  body("isRepeat").optional().isBoolean().withMessage("isRepeat must be a boolean"),
  body("isPageRepeat").optional().isBoolean().withMessage("isPageRepeat must be a boolean"),
  body("visitNumber").optional().isInt({ min: 1 }).withMessage("visitNumber must be a positive integer"),
  body("pageVisitNumber").optional().isInt({ min: 1 }).withMessage("pageVisitNumber must be a positive integer"),
];

const summaryValidation = [
  query("path").optional().isString().trim(),
];

const dashboardValidation = [
  query("search").optional().isString().trim(),
  query("path").optional().isString().trim(),
  query("days")
    .optional({ values: "falsy" })
    .isInt({ min: 1 })
    .withMessage("days must be a positive integer"),
];

router.post(
  "/visit",
  recordVisitValidation,
  validateRequest,
  recordPageVisit,
);

router.get(
  "/summary",
  summaryValidation,
  validateRequest,
  getVisitSummary,
);

router.get(
  "/dashboard",
  authMiddleware,
  requireWebsiteAdmin,
  dashboardValidation,
  validateRequest,
  getAnalyticsDashboard,
);

export default router;
