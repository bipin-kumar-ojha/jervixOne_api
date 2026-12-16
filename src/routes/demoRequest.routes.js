import express from "express";
import { body, param, query } from "express-validator";
import { authMiddleware, requireWebsiteAdmin } from "../middlewares/auth.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import { DEMO_REQUEST_STATUSES } from "../models/demoRequest.model.js";
import {
  createDemoRequest,
  getAllDemoRequests,
  getDemoRequests,
  updateDemoRequestStatus,
} from "../controllers/demoRequest.controller.js";

const router = express.Router();

const requiredTrimmedString = (field, label) =>
  body(field)
    .isString()
    .withMessage(`${label} is required`)
    .bail()
    .trim()
    .notEmpty()
    .withMessage(`${label} is required`);

const optionalTrimmedString = (field) =>
  body(field)
    .optional()
    .isString()
    .withMessage(`${field} must be a string`)
    .trim();

const createDemoRequestValidation = [
  requiredTrimmedString("founderName", "Founder name"),
  requiredTrimmedString("companyName", "Company name"),
  requiredTrimmedString("businessInfo", "Business info"),
  requiredTrimmedString("whatsapp", "WhatsApp number"),
  optionalTrimmedString("source"),
  optionalTrimmedString("utmSource"),
  optionalTrimmedString("utmMedium"),
  optionalTrimmedString("utmCampaign"),
];

const filterDemoRequestsValidation = [
  query("status")
    .optional()
    .isIn(DEMO_REQUEST_STATUSES)
    .withMessage("Invalid demo request status"),
  query("source").optional().trim().notEmpty().withMessage("Source cannot be empty"),
  query("search").optional().trim().notEmpty().withMessage("Search cannot be empty"),
];

const listDemoRequestsValidation = [
  ...filterDemoRequestsValidation,
  query("page").optional().isInt({ min: 1 }).withMessage("Page must be a positive number"),
  query("limit").optional().isInt({ min: 1, max: 100 }).withMessage("Limit must be between 1 and 100"),
];

const updateStatusValidation = [
  param("id").isMongoId().withMessage("Invalid demo request ID"),
  body("status")
    .isString()
    .withMessage("Status is required")
    .bail()
    .trim()
    .isIn(DEMO_REQUEST_STATUSES)
    .withMessage("Invalid demo request status"),
];

router.post(
  "/",
  createDemoRequestValidation,
  validateRequest,
  createDemoRequest,
);

router.get(
  "/all",
  authMiddleware,
  requireWebsiteAdmin,
  filterDemoRequestsValidation,
  validateRequest,
  getAllDemoRequests,
);

router.get(
  "/",
  authMiddleware,
  requireWebsiteAdmin,
  listDemoRequestsValidation,
  validateRequest,
  getDemoRequests,
);

router.patch(
  "/:id",
  authMiddleware,
  requireWebsiteAdmin,
  updateStatusValidation,
  validateRequest,
  updateDemoRequestStatus,
);

export default router;
