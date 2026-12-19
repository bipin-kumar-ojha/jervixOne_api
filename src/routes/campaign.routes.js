import express from "express";
import { body, param } from "express-validator";
import { authMiddleware, requireWebsiteAdmin } from "../middlewares/auth.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import {
  createEmailTemplate,
  deleteEmailTemplate,
  getCampaignHistory,
  getCampaignHistoryById,
  getCampaignLeads,
  getEmailTemplates,
  launchEmailCampaign,
  sendTestCampaignEmail,
} from "../controllers/campaign.controller.js";

const router = express.Router();

const requiredTrimmedString = (field, label = field) =>
  body(field)
    .isString()
    .withMessage(`${label} is required`)
    .bail()
    .trim()
    .notEmpty()
    .withMessage(`${label} is required`);

const optionalSenderValidation = [
  body("senderName")
    .optional({ values: "falsy" })
    .isString()
    .withMessage("senderName must be a string")
    .trim(),
  body("senderEmail")
    .optional({ values: "falsy" })
    .isString()
    .withMessage("senderEmail must be a string")
    .bail()
    .trim()
    .isEmail()
    .withMessage("Valid senderEmail is required"),
];

const createTemplateValidation = [
  requiredTrimmedString("name", "Template name"),
  requiredTrimmedString("subject", "Email subject"),
  requiredTrimmedString("htmlContent", "HTML content"),
];

const idParamValidation = [
  param("id").isMongoId().withMessage("Invalid ID"),
];

const sendTestValidation = [
  requiredTrimmedString("testEmail", "Test email")
    .bail()
    .isEmail()
    .withMessage("Valid testEmail is required"),
  requiredTrimmedString("subject", "Email subject"),
  requiredTrimmedString("htmlContent", "HTML content"),
  ...optionalSenderValidation,
];

const sendCampaignValidation = [
  requiredTrimmedString("campaignTitle", "Campaign title"),
  requiredTrimmedString("subject", "Email subject"),
  requiredTrimmedString("htmlContent", "HTML content"),
  ...optionalSenderValidation,
  body("recipients")
    .isArray({ min: 1 })
    .withMessage("Recipients must be a non-empty array")
    .bail()
    .custom((recipients) => {
      for (const item of recipients) {
        if (!item || typeof item !== "object" || typeof item.email !== "string" || !item.email.trim()) {
          throw new Error("Each recipient must include a valid email");
        }
      }
      return true;
    }),
];

router.use(authMiddleware, requireWebsiteAdmin);

router.get("/leads", getCampaignLeads);

router.get("/templates", getEmailTemplates);
router.post("/templates", createTemplateValidation, validateRequest, createEmailTemplate);
router.delete("/templates/:id", idParamValidation, validateRequest, deleteEmailTemplate);

router.post("/test", sendTestValidation, validateRequest, sendTestCampaignEmail);
router.post("/send", sendCampaignValidation, validateRequest, launchEmailCampaign);

router.get("/history", getCampaignHistory);
router.get("/history/:id", idParamValidation, validateRequest, getCampaignHistoryById);

export default router;
