import mongoose from "mongoose";
import DemoRequest, { DEMO_REQUEST_STATUSES } from "../models/demoRequest.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const trimString = (value) => (typeof value === "string" ? value.trim() : "");

const getPagination = (query = {}) => {
  const page = Math.max(Number.parseInt(query.page, 10) || 1, 1);
  const limit = Math.min(Math.max(Number.parseInt(query.limit, 10) || DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
  const skip = (page - 1) * limit;

  return { page, limit, skip };
};

export const buildDemoRequestFilters = (query = {}) => {
  const filters = {};
  const status = trimString(query.status);
  const source = trimString(query.source);
  const search = trimString(query.search);

  if (status) {
    if (!DEMO_REQUEST_STATUSES.includes(status)) {
      throw new ApiError(400, "Invalid demo request status");
    }
    filters.status = status;
  }

  if (source) {
    filters.source = source;
  }

  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filters.$or = [
      { founderName: regex },
      { companyName: regex },
      { businessInfo: regex },
      { whatsapp: regex },
      { source: regex },
      { utmSource: regex },
      { utmCampaign: regex },
    ];
  }

  return filters;
};

export const createDemoRequest = asyncHandler(async (req, res) => {
  const founderName = trimString(req.body.founderName);
  const companyName = trimString(req.body.companyName);
  const businessInfo = trimString(req.body.businessInfo);
  const whatsapp = trimString(req.body.whatsapp);
  const rawSource = trimString(req.body.source);
  const utmSource = trimString(req.body.utmSource);
  const utmMedium = trimString(req.body.utmMedium);
  const utmCampaign = trimString(req.body.utmCampaign);

  const missingFields = [
    ["founderName", founderName],
    ["companyName", companyName],
    ["businessInfo", businessInfo],
    ["whatsapp", whatsapp],
  ]
    .filter(([, value]) => !value)
    .map(([field]) => field);

  if (missingFields.length > 0) {
    throw new ApiError(
      400,
      `${missingFields.join(", ")} ${missingFields.length === 1 ? "is" : "are"} required`,
    );
  }

  const source = rawSource || (utmSource.toLowerCase() === "visiting_card" ? "visiting_card" : "home_page");

  const demoRequest = await DemoRequest.create({
    founderName,
    companyName,
    businessInfo,
    whatsapp,
    source,
    utmSource,
    utmMedium,
    utmCampaign,
    status: "pending",
  });

  res.status(201).json({
    success: true,
    message: "Demo preview request saved successfully.",
    data: demoRequest,
  });
});

export const getDemoRequests = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filters = buildDemoRequestFilters(req.query);

  const [demoRequests, total] = await Promise.all([
    DemoRequest.find(filters)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    DemoRequest.countDocuments(filters),
  ]);

  res.status(200).json({
    success: true,
    data: demoRequests,
    pagination: {
      page,
      limit,
      total,
      pages: Math.ceil(total / limit),
    },
  });
});

export const getAllDemoRequests = asyncHandler(async (req, res) => {
  const filters = buildDemoRequestFilters(req.query);

  const demoRequests = await DemoRequest.find(filters)
    .sort({ createdAt: -1 })
    .lean();

  res.status(200).json({
    success: true,
    total: demoRequests.length,
    data: demoRequests,
  });
});

export const updateDemoRequestStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    throw new ApiError(400, "Invalid demo request ID");
  }

  const status = trimString(req.body.status);
  if (!DEMO_REQUEST_STATUSES.includes(status)) {
    throw new ApiError(400, "Invalid demo request status");
  }

  const demoRequest = await DemoRequest.findByIdAndUpdate(
    id,
    { status },
    { new: true, runValidators: true },
  );

  if (!demoRequest) {
    throw new ApiError(404, "Demo request not found");
  }

  res.status(200).json({
    success: true,
    message: "Demo request status updated successfully.",
    data: demoRequest,
  });
});
