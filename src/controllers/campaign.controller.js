import mongoose from "mongoose";
import EmailTemplate from "../models/emailTemplate.model.js";
import EmailCampaign from "../models/emailCampaign.model.js";
import WebsiteLead from "../models/websiteLead.model.js";
import Partner from "../models/partner.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { sendEmail } from "../services/mail.service.js";

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BATCH_SIZE = 5;

const DEFAULT_PROMO_TEMPLATE = {
  name: "Free Single-Page Website – Valid till 31st Dec 2026",
  subject: "Claim a Free Single-Page Website for {{business_name}} – Valid till 31st Dec 2026",
  isDefault: true,
  htmlContent: `
<div style="margin:0;padding:0;background:#f4f6fb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 16px;">
    <tr>
      <td align="center">
        <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;border:1px solid #e5e7eb;overflow:hidden;">
          <tr>
            <td style="background:#14213d;padding:24px 32px;color:#ffffff;">
              <div style="font-size:12px;letter-spacing:1.2px;text-transform:uppercase;color:#93c5fd;font-weight:600;">Jervix Technologies • Limited Year-End Offer</div>
              <h1 style="margin:8px 0 0;font-size:22px;line-height:1.35;color:#ffffff;">Free Single-Page Website for {{business_name}}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 32px;color:#1f2937;font-size:15px;line-height:1.65;">
              <p style="margin:0 0 16px;">Hi {{name}},</p>
              <p style="margin:0 0 16px;">
                We are helping growth-focused teams like <strong>{{business_name}}</strong> launch a high-converting online presence at zero development cost.
                Claim a custom-designed, mobile-responsive single-page website built by the <strong>Jervix Technologies</strong> engineering team — valid till <strong>31st Dec 2026</strong>.
              </p>
              <table width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:16px 20px;">
                <tr>
                  <td style="font-size:14px;color:#334155;line-height:1.7;">
                    • Modern custom UI tailored to {{business_name}}<br/>
                    • Lead capture form &amp; WhatsApp CTA integration<br/>
                    • Fast, SEO-ready launch with zero upfront design fee
                  </td>
                </tr>
              </table>
              <p style="margin:24px 0;">
                <a href="https://www.jervix.com" style="display:inline-block;padding:12px 24px;background:#2457f5;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14px;">
                  Claim Your Free Website Preview
                </a>
              </p>
              <p style="margin:0;color:#4b5563;font-size:14px;">
                Warm regards,<br/>
                <strong>Jervix Technologies</strong><br/>
                <a href="https://www.jervix.com" style="color:#2457f5;text-decoration:none;">www.jervix.com</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 32px;background:#f9fafb;border-top:1px solid #e5e7eb;font-size:12px;color:#6b7280;">
              Offer valid till 31st Dec 2026. Reply to this email if you would like to schedule a quick walkthrough.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</div>
  `.trim(),
};

const trimString = (value) => (typeof value === "string" ? value.trim() : "");

const escapeHtml = (value = "") =>
  String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");

export const applyMergeTags = (
  text = "",
  { name, businessName } = {},
  { escapeHtmlValues = false } = {},
) => {
  const safeName = trimString(name) || "Partner";
  const safeBusinessName = trimString(businessName) || "Your Business";

  const nameValue = escapeHtmlValues ? escapeHtml(safeName) : safeName;
  const businessValue = escapeHtmlValues ? escapeHtml(safeBusinessName) : safeBusinessName;

  return String(text)
    .replace(/\{\{\s*name\s*\}\}/gi, () => nameValue)
    .replace(/\{\{\s*business_name\s*\}\}/gi, () => businessValue);
};

const resolveSenderConfig = (body = {}) => {
  const senderName = trimString(body.senderName)
    || process.env.BREVO_FROM_NAME?.trim()
    || "Jervix Technologies";
  const explicitEmail = trimString(body.senderEmail).toLowerCase();
  const defaultEmail = process.env.BREVO_FROM_EMAIL?.trim().toLowerCase()
    || process.env.MAIL_FROM?.trim().toLowerCase()
    || "info@jervix.com";
  const senderEmail = explicitEmail || defaultEmail;

  return {
    senderName,
    senderEmail,
    from: explicitEmail ? { email: explicitEmail, name: senderName } : undefined,
    fromName: senderName,
    replyTo: senderEmail,
  };
};

export const getCampaignLeads = asyncHandler(async (req, res) => {
  const [websiteLeads, partners] = await Promise.all([
    WebsiteLead.find({})
      .select("name email organizationName leadType source createdAt")
      .sort({ createdAt: -1 })
      .lean(),
    Partner
      ? Partner.find({})
          .select("contactName businessEmail companyName source createdAt")
          .sort({ createdAt: -1 })
          .lean()
      : Promise.resolve([]),
  ]);

  const combined = [
    ...websiteLeads.map((lead) => ({
      _id: lead._id,
      name: trimString(lead.name),
      email: trimString(lead.email).toLowerCase(),
      businessName: trimString(lead.organizationName),
      source: trimString(lead.leadType || lead.source) || "website_lead",
      createdAt: lead.createdAt ? new Date(lead.createdAt).getTime() : 0,
    })),
    ...partners.map((partner) => ({
      _id: partner._id,
      name: trimString(partner.contactName),
      email: trimString(partner.businessEmail).toLowerCase(),
      businessName: trimString(partner.companyName),
      source: trimString(partner.source) || "partner",
      createdAt: partner.createdAt ? new Date(partner.createdAt).getTime() : 0,
    })),
  ].sort((a, b) => b.createdAt - a.createdAt);

  const seenEmails = new Set();
  const data = [];

  for (const item of combined) {
    if (!item.email || seenEmails.has(item.email)) continue;
    seenEmails.add(item.email);
    data.push({
      id: String(item._id),
      _id: item._id,
      name: item.name,
      email: item.email,
      businessName: item.businessName,
      source: item.source,
    });
  }

  res.status(200).json({
    success: true,
    data,
  });
});

export const getEmailTemplates = asyncHandler(async (req, res) => {
  const count = await EmailTemplate.countDocuments();
  if (count === 0) {
    await EmailTemplate.create(DEFAULT_PROMO_TEMPLATE);
  }

  const templates = await EmailTemplate.find({})
    .sort({ isDefault: -1, updatedAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    data: templates,
  });
});

export const createEmailTemplate = asyncHandler(async (req, res) => {
  const name = trimString(req.body.name);
  const subject = trimString(req.body.subject);
  const htmlContent = typeof req.body.htmlContent === "string" ? req.body.htmlContent.trim() : "";

  if (!name || !subject || !htmlContent) {
    throw new ApiError(400, "name, subject, and htmlContent are required");
  }

  const template = await EmailTemplate.create({
    name,
    subject,
    htmlContent,
    isDefault: false,
    createdBy: req.user?._id || null,
  });

  res.status(201).json({
    success: true,
    message: "Template saved successfully.",
    data: template,
  });
});

export const deleteEmailTemplate = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "Invalid template ID");
  }

  const template = await EmailTemplate.findById(id);
  if (!template) {
    throw new ApiError(404, "Template not found");
  }

  if (template.isDefault === true) {
    throw new ApiError(400, "Default template cannot be deleted");
  }

  await EmailTemplate.findByIdAndDelete(id);

  res.status(200).json({
    success: true,
    message: "Template deleted.",
  });
});

export const sendTestCampaignEmail = asyncHandler(async (req, res) => {
  const testEmail = trimString(req.body.testEmail).toLowerCase();
  const subject = trimString(req.body.subject);
  const htmlContent = typeof req.body.htmlContent === "string" ? req.body.htmlContent : "";

  if (!EMAIL_REGEX.test(testEmail)) {
    throw new ApiError(400, "Valid testEmail is required");
  }
  if (!subject || !htmlContent.trim()) {
    throw new ApiError(400, "subject and htmlContent are required");
  }

  const sampleContext = { name: "Rohan Verma", businessName: "FinScale Labs" };
  const mergedSubject = applyMergeTags(subject, sampleContext);
  const mergedHtml = applyMergeTags(htmlContent, sampleContext, { escapeHtmlValues: true });
  const sender = resolveSenderConfig(req.body);

  await sendEmail({
    to: testEmail,
    from: sender.from,
    fromName: sender.fromName,
    replyTo: sender.replyTo,
    subject: mergedSubject,
    html: mergedHtml,
  });

  res.status(200).json({
    success: true,
    message: `Test email sent successfully to ${testEmail}`,
  });
});

export const launchEmailCampaign = asyncHandler(async (req, res) => {
  const campaignTitle = trimString(req.body.campaignTitle);
  const subject = trimString(req.body.subject);
  const htmlContent = typeof req.body.htmlContent === "string" ? req.body.htmlContent : "";
  const rawRecipients = Array.isArray(req.body.recipients) ? req.body.recipients : [];

  if (!campaignTitle || !subject || !htmlContent.trim()) {
    throw new ApiError(400, "campaignTitle, subject, and htmlContent are required");
  }

  const validRecipients = [];
  const seenEmails = new Set();

  for (const item of rawRecipients) {
    const email = trimString(item?.email).toLowerCase();
    if (!EMAIL_REGEX.test(email) || seenEmails.has(email)) continue;
    seenEmails.add(email);
    validRecipients.push({
      name: trimString(item?.name),
      email,
      businessName: trimString(item?.businessName),
      status: "Queued",
      detail: "",
    });
  }

  if (validRecipients.length === 0) {
    throw new ApiError(400, "At least one valid recipient email is required");
  }

  const sender = resolveSenderConfig(req.body);

  const campaign = await EmailCampaign.create({
    campaignTitle,
    senderName: sender.senderName,
    senderEmail: sender.senderEmail,
    subject,
    htmlContent,
    total: validRecipients.length,
    sent: 0,
    failed: 0,
    status: "Sending",
    recipients: validRecipients,
    sentAt: new Date(),
    createdBy: req.user?._id || null,
  });

  let sentCount = 0;
  let failedCount = 0;
  const updatedRecipients = [...validRecipients];

  for (let i = 0; i < validRecipients.length; i += BATCH_SIZE) {
    const batch = validRecipients.slice(i, i + BATCH_SIZE);

    await Promise.all(
      batch.map(async (recipient, offset) => {
        const index = i + offset;
        const mergeContext = {
          name: recipient.name,
          businessName: recipient.businessName,
        };
        const mergedSubject = applyMergeTags(subject, mergeContext);
        const mergedHtml = applyMergeTags(htmlContent, mergeContext, { escapeHtmlValues: true });

        try {
          await sendEmail({
            to: recipient.email,
            from: sender.from,
            fromName: sender.fromName,
            replyTo: sender.replyTo,
            subject: mergedSubject,
            html: mergedHtml,
          });
          sentCount += 1;
          updatedRecipients[index] = {
            ...recipient,
            status: "Sent",
            detail: "Delivered",
          };
        } catch (error) {
          failedCount += 1;
          updatedRecipients[index] = {
            ...recipient,
            status: "Failed",
            detail: error?.response?.body?.errors?.[0]?.message || error?.message || "Delivery failed",
          };
        }
      }),
    );
  }

  const completedAt = new Date();
  const updatedCampaign = await EmailCampaign.findByIdAndUpdate(
    campaign._id,
    {
      sent: sentCount,
      failed: failedCount,
      status: "Completed",
      recipients: updatedRecipients,
      sentAt: completedAt,
    },
    { new: true },
  );

  res.status(201).json({
    success: true,
    message: "Campaign dispatched.",
    data: updatedCampaign || {
      ...campaign.toObject?.(),
      sent: sentCount,
      failed: failedCount,
      status: "Completed",
      recipients: updatedRecipients,
      sentAt: completedAt,
    },
  });
});

export const getCampaignHistory = asyncHandler(async (req, res) => {
  const campaigns = await EmailCampaign.find({})
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    data: campaigns,
  });
});

export const getCampaignHistoryById = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "Invalid campaign ID");
  }

  const campaign = await EmailCampaign.findById(id).lean();
  if (!campaign) {
    throw new ApiError(404, "Campaign not found");
  }

  res.status(200).json({
    success: true,
    data: campaign,
  });
});
