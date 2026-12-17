import mongoose from "mongoose";
import Partner, {
  PARTNERSHIP_TYPES,
  PARTNER_SERVICE_INTERESTS,
  PARTNER_SOURCES,
  PARTNER_STATUSES,
} from "../models/partner.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const trimString = (value) => (typeof value === "string" ? value.trim() : "");

const normalizeServiceInterests = (value) => {
  if (!Array.isArray(value)) return [];

  const unique = [];
  for (const item of value) {
    const trimmed = trimString(item);
    if (trimmed && !unique.includes(trimmed)) {
      unique.push(trimmed);
    }
  }
  return unique;
};

const extractCorePartnerFields = (body = {}) => ({
  companyName: trimString(body.companyName),
  websiteUrl: trimString(body.websiteUrl),
  contactName: trimString(body.contactName),
  role: trimString(body.role),
  businessEmail: trimString(body.businessEmail).toLowerCase(),
  whatsapp: trimString(body.whatsapp),
  partnershipType: trimString(body.partnershipType),
  serviceInterests: normalizeServiceInterests(body.serviceInterests),
  notes: trimString(body.notes),
});

const validateCorePartnerFields = (fields, { requireNda = false, ndaAccepted } = {}) => {
  const missing = [
    ["companyName", fields.companyName],
    ["websiteUrl", fields.websiteUrl],
    ["contactName", fields.contactName],
    ["role", fields.role],
    ["businessEmail", fields.businessEmail],
    ["whatsapp", fields.whatsapp],
    ["partnershipType", fields.partnershipType],
  ]
    .filter(([, value]) => !value)
    .map(([field]) => field);

  if (missing.length > 0) {
    throw new ApiError(400, `${missing.join(", ")} ${missing.length === 1 ? "is" : "are"} required`);
  }

  if (!PARTNERSHIP_TYPES.includes(fields.partnershipType)) {
    throw new ApiError(400, "Invalid partnership type");
  }

  if (!fields.serviceInterests.length) {
    throw new ApiError(400, "At least one service interest is required");
  }

  const invalidInterest = fields.serviceInterests.find(
    (interest) => !PARTNER_SERVICE_INTERESTS.includes(interest),
  );
  if (invalidInterest) {
    throw new ApiError(400, `Invalid service interest: ${invalidInterest}`);
  }

  if (requireNda && ndaAccepted !== true) {
    throw new ApiError(400, "NDA acceptance is required");
  }
};

export const buildPartnerFilters = (query = {}) => {
  const filters = {};
  const status = trimString(query.status);
  const partnershipType = trimString(query.partnershipType);
  const search = trimString(query.search);

  if (status) {
    if (!PARTNER_STATUSES.includes(status)) {
      throw new ApiError(400, "Invalid partner status");
    }
    filters.status = status;
  }

  if (partnershipType) {
    if (!PARTNERSHIP_TYPES.includes(partnershipType)) {
      throw new ApiError(400, "Invalid partnership type");
    }
    filters.partnershipType = partnershipType;
  }

  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filters.$or = [
      { companyName: regex },
      { websiteUrl: regex },
      { contactName: regex },
      { role: regex },
      { businessEmail: regex },
      { whatsapp: regex },
      { partnershipType: regex },
      { commissionTerms: regex },
      { notes: regex },
      { internalNotes: regex },
    ];
  }

  return filters;
};

export const createPublicPartner = asyncHandler(async (req, res) => {
  const fields = extractCorePartnerFields(req.body);
  validateCorePartnerFields(fields, {
    requireNda: true,
    ndaAccepted: req.body.ndaAccepted,
  });

  const partner = await Partner.create({
    ...fields,
    ndaAccepted: true,
    status: "pending_review",
    internalNotes: "",
    commissionTerms: "",
    source: "public_partners_page",
  });

  res.status(201).json({
    success: true,
    message: "Partnership application saved with pending_review status.",
    data: partner,
  });
});

export const createAdminPartner = asyncHandler(async (req, res) => {
  const fields = extractCorePartnerFields(req.body);
  validateCorePartnerFields(fields, { requireNda: false });

  const status = trimString(req.body.status) || "approved";
  if (!PARTNER_STATUSES.includes(status)) {
    throw new ApiError(400, "Invalid partner status");
  }

  const source = trimString(req.body.source) || "admin_onboarding";
  if (!PARTNER_SOURCES.includes(source)) {
    throw new ApiError(400, "Invalid partner source");
  }

  const ndaAccepted = req.body.ndaAccepted === undefined ? false : Boolean(req.body.ndaAccepted);

  const partner = await Partner.create({
    ...fields,
    ndaAccepted,
    status,
    commissionTerms: trimString(req.body.commissionTerms),
    internalNotes: trimString(req.body.internalNotes),
    source,
  });

  res.status(201).json({
    success: true,
    data: partner,
  });
});

export const getPartners = asyncHandler(async (req, res) => {
  const filters = buildPartnerFilters(req.query);

  const partners = await Partner.find(filters)
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    total: partners.length,
    data: partners,
  });
});

export const getAllPartners = getPartners;

const STRING_UPDATE_FIELDS = [
  "companyName",
  "websiteUrl",
  "contactName",
  "role",
  "whatsapp",
  "notes",
  "commissionTerms",
  "internalNotes",
];

const REQUIRED_NON_EMPTY_UPDATE_FIELDS = new Set([
  "companyName",
  "websiteUrl",
  "contactName",
  "role",
  "whatsapp",
]);

export const updatePartner = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "Invalid partner ID");
  }

  const updates = {};

  for (const field of STRING_UPDATE_FIELDS) {
    if (req.body[field] !== undefined) {
      const value = trimString(req.body[field]);
      if (REQUIRED_NON_EMPTY_UPDATE_FIELDS.has(field) && !value) {
        throw new ApiError(400, `${field} cannot be empty`);
      }
      updates[field] = value;
    }
  }

  if (req.body.businessEmail !== undefined) {
    const email = trimString(req.body.businessEmail).toLowerCase();
    if (!email) {
      throw new ApiError(400, "businessEmail cannot be empty");
    }
    updates.businessEmail = email;
  }

  if (req.body.partnershipType !== undefined) {
    const partnershipType = trimString(req.body.partnershipType);
    if (!PARTNERSHIP_TYPES.includes(partnershipType)) {
      throw new ApiError(400, "Invalid partnership type");
    }
    updates.partnershipType = partnershipType;
  }

  if (req.body.serviceInterests !== undefined) {
    const serviceInterests = normalizeServiceInterests(req.body.serviceInterests);
    if (!serviceInterests.length) {
      throw new ApiError(400, "At least one service interest is required");
    }
    const invalidInterest = serviceInterests.find(
      (interest) => !PARTNER_SERVICE_INTERESTS.includes(interest),
    );
    if (invalidInterest) {
      throw new ApiError(400, `Invalid service interest: ${invalidInterest}`);
    }
    updates.serviceInterests = serviceInterests;
  }

  if (req.body.ndaAccepted !== undefined) {
    if (typeof req.body.ndaAccepted !== "boolean") {
      throw new ApiError(400, "ndaAccepted must be a boolean");
    }
    updates.ndaAccepted = req.body.ndaAccepted;
  }

  if (req.body.status !== undefined) {
    const status = trimString(req.body.status);
    if (!PARTNER_STATUSES.includes(status)) {
      throw new ApiError(400, "Invalid partner status");
    }
    updates.status = status;
  }

  if (req.body.source !== undefined) {
    const source = trimString(req.body.source);
    if (!PARTNER_SOURCES.includes(source)) {
      throw new ApiError(400, "Invalid partner source");
    }
    updates.source = source;
  }

  if (Object.keys(updates).length === 0) {
    throw new ApiError(400, "At least one valid field must be provided for update");
  }

  const partner = await Partner.findByIdAndUpdate(
    id,
    updates,
    { new: true, runValidators: true },
  );

  if (!partner) {
    throw new ApiError(404, "Partner not found");
  }

  res.status(200).json({
    success: true,
    data: partner,
  });
});
