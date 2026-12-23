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
  optionalTrimmedString("osVersion"),
  optionalTrimmedString("deviceModel"),
  optionalTrimmedString("deviceType"),
  optionalTrimmedString("architecture"),
  optionalTrimmedString("systemName"),
  optionalTrimmedString("browserLabel"),
  optionalTrimmedString("userAgent"),
  optionalTrimmedString("timezone"),
  optionalTrimmedString("language"),
  optionalTrimmedString("referrer"),
  optionalTrimmedString("screen"),
  body("cpuCores").optional({ nullable: true }).isFloat({ min: 1, max: 512 }).withMessage("cpuCores must be a valid number"),
  body("memoryGb").optional({ nullable: true }).isFloat({ min: 0.1, max: 4096 }).withMessage("memoryGb must be a valid number"),
  body("latitude").optional({ nullable: true }).isFloat({ min: -90, max: 90 }).withMessage("latitude must be between -90 and 90"),
  body("longitude").optional({ nullable: true }).isFloat({ min: -180, max: 180 }).withMessage("longitude must be between -180 and 180"),
  body("isRepeat").optional().isBoolean().withMessage("isRepeat must be a boolean"),
  body("isPageRepeat").optional().isBoolean().withMessage("isPageRepeat must be a boolean"),
  body("visitNumber").optional().isInt({ min: 1 }).withMessage("visitNumber must be a positive integer"),
  body("pageVisitNumber").optional().isInt({ min: 1 }).withMessage("pageVisitNumber must be a positive integer"),
  body("webdriver").optional().isBoolean().withMessage("webdriver must be a boolean"),
  body("ignoreInternal").optional().isBoolean().withMessage("ignoreInternal must be a boolean"),
];

const botFilterValidation = [
  query("includeBots")
    .optional({ values: "falsy" })
    .isIn(["true", "false"])
    .withMessage("includeBots must be 'true' or 'false'"),
  query("type")
    .optional({ values: "falsy" })
    .trim()
    .toLowerCase()
    .isIn(["all", "humans", "bots"])
    .withMessage("type must be 'all', 'humans', or 'bots'"),
];

const summaryValidation = [
  query("path").optional().isString().trim(),
  ...botFilterValidation,
];

const dashboardValidation = [
  query("search").optional().isString().trim(),
  query("path").optional().isString().trim(),
  ...botFilterValidation,
  query("days")
    .optional({ values: "falsy" })
    .custom((value) => {
      const normalized = String(value).trim().toLowerCase();
      if (normalized === "all") return true;
      const parsed = Number.parseInt(normalized, 10);
      return Number.isFinite(parsed) && parsed >= 1;
    })
    .withMessage("days must be a positive integer or 'all'"),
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
