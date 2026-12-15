import mongoose from "mongoose";
import { Module } from "../../models/module.model.js";
import { PlanModule } from "../../models/planModule.model.js";
import { OrganizationModule } from "../../models/organizationModule.model.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import { logAudit } from "../../services/audit.service.js";
import {
  ensureModuleCatalog,
  getOrganizationModules,
  normalizeModuleCode,
  updateModuleAccess,
  resetModuleAccess,
  bulkUpdateModuleAccess,
} from "../../services/moduleAccess.service.js";

/**
 * POST /api/internal/modules
 * Create a new module definition.
 */
export const createModule = asyncHandler(async (req, res) => {
  const {
    name,
    moduleCode,
    route,
    description = "",
    icon = "",
    category = "General",
    placement = "sidebar",
    status = "active",
    displayOrder = 0,
    isCore = false,
    isPremium = false,
    metadata = {},
  } = req.body;

  if (!name || !moduleCode || !route) {
    throw new ApiError(400, "name, moduleCode, and route are required");
  }

  if (placement && !["sidebar", "workspace", "settings"].includes(placement)) {
    throw new ApiError(400, "Invalid placement. Allowed values: sidebar, workspace, settings");
  }

  const normalizedCode = normalizeModuleCode(moduleCode);
  if (!/^[A-Z0-9_]+$/.test(normalizedCode)) {
    throw new ApiError(
      400,
      "moduleCode must contain only uppercase alphanumeric characters and underscores"
    );
  }

  const existing = await Module.findOne({ moduleCode: normalizedCode });
  if (existing) {
    throw new ApiError(409, `Module code '${normalizedCode}' already exists`);
  }

  const module = await Module.create({
    name: name.trim(),
    moduleCode: normalizedCode,
    route: route.trim(),
    description: description.trim(),
    icon: icon.trim(),
    category: category.trim(),
    placement: placement || "sidebar",
    status,
    displayOrder: Number(displayOrder) || 0,
    isCore: Boolean(isCore),
    isPremium: Boolean(isPremium),
    metadata,
    createdBy: req.internalAdmin?._id || null,
    updatedBy: req.internalAdmin?._id || null,
  });

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_CREATED",
    resource: "Module",
    resourceId: module._id,
    metadata: { moduleCode: module.moduleCode, name: module.name, status: module.status, placement: module.placement },
    req,
  });

  res.status(201).json({
    success: true,
    message: "Module created successfully",
    data: { module },
  });
});

/**
 * GET /api/internal/modules
 * Lists all modules with pagination, search, status/category/placement filter, and sorting.
 */
export const listModules = asyncHandler(async (req, res) => {
  const isAll = req.query.all === "true";
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = isAll
    ? 1000
    : Math.min(1000, Math.max(1, parseInt(req.query.limit, 10) || 20));
  const search = req.query.search?.trim();
  const status = req.query.status?.trim();
  const category = req.query.category?.trim();
  const placement = req.query.placement?.trim();
  const sortBy = req.query.sortBy || "displayOrder";
  const sortOrder = req.query.sortOrder === "desc" ? -1 : 1;

  const query = {};

  if (status) {
    query.status = status;
  }

  if (category) {
    query.category = category;
  }

  if (placement) {
    query.placement = placement;
  }

  if (search) {
    query.$or = [
      { name: { $regex: search, $options: "i" } },
      { moduleCode: { $regex: search, $options: "i" } },
      { description: { $regex: search, $options: "i" } },
    ];
  }

  const [total, modules] = await Promise.all([
    Module.countDocuments(query),
    Module.find(query)
      .sort({ [sortBy]: sortOrder, name: 1 })
      .skip(isAll ? 0 : (page - 1) * limit)
      .limit(limit)
      .lean(),
  ]);

  res.status(200).json({
    success: true,
    data: {
      modules,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit) || 1,
      },
    },
  });
});

/**
 * GET /api/internal/modules/:id
 * Get single module by ID or moduleCode.
 */
export const getModule = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isMongoId = mongoose.Types.ObjectId.isValid(id);

  const query = isMongoId
    ? { _id: id }
    : { moduleCode: id.trim().toUpperCase() };

  const module = await Module.findOne(query).lean();
  if (!module) {
    throw new ApiError(404, "Module not found");
  }

  res.status(200).json({
    success: true,
    data: { module },
  });
});

/**
 * PUT /api/internal/modules/:id
 * Update module properties (moduleCode remains immutable).
 */
export const updateModule = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isMongoId = mongoose.Types.ObjectId.isValid(id);

  const query = isMongoId
    ? { _id: id }
    : { moduleCode: id.trim().toUpperCase() };

  const existingModule = await Module.findOne(query);
  if (!existingModule) {
    throw new ApiError(404, "Module not found");
  }

  const allowedUpdates = [
    "name",
    "route",
    "description",
    "icon",
    "category",
    "placement",
    "status",
    "displayOrder",
    "isCore",
    "isPremium",
    "metadata",
  ];


  for (const field of allowedUpdates) {
    if (req.body[field] !== undefined) {
      existingModule[field] = req.body[field];
    }
  }

  existingModule.updatedBy = req.internalAdmin?._id || null;
  await existingModule.save();

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_UPDATED",
    resource: "Module",
    resourceId: existingModule._id,
    metadata: { moduleCode: existingModule.moduleCode, updates: req.body },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Module updated successfully",
    data: { module: existingModule },
  });
});

/**
 * PATCH /api/internal/modules/:id/status
 * Update module status (active, inactive, coming_soon, deprecated).
 */
export const updateModuleStatus = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const { status } = req.body;

  if (!["active", "inactive", "coming_soon", "deprecated"].includes(status)) {
    throw new ApiError(
      400,
      "Invalid status. Allowed values: active, inactive, coming_soon, deprecated"
    );
  }

  const isMongoId = mongoose.Types.ObjectId.isValid(id);
  const query = isMongoId
    ? { _id: id }
    : { moduleCode: id.trim().toUpperCase() };

  const module = await Module.findOneAndUpdate(
    query,
    { $set: { status, updatedBy: req.internalAdmin?._id || null } },
    { new: true, runValidators: true }
  );

  if (!module) {
    throw new ApiError(404, "Module not found");
  }

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_STATUS_UPDATED",
    resource: "Module",
    resourceId: module._id,
    metadata: { moduleCode: module.moduleCode, newStatus: status },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Module status updated successfully",
    data: { module },
  });
});

/**
 * DELETE /api/internal/modules/:id
 * Delete module if not in use by plans or organizations.
 */
export const deleteModule = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isMongoId = mongoose.Types.ObjectId.isValid(id);

  const query = isMongoId
    ? { _id: id }
    : { moduleCode: id.trim().toUpperCase() };

  const module = await Module.findOne(query);
  if (!module) {
    throw new ApiError(404, "Module not found");
  }

  // Check if assigned to any plans
  const planModuleCount = await PlanModule.countDocuments({ moduleId: module._id });
  if (planModuleCount > 0) {
    throw new ApiError(
      409,
      "Cannot physically delete a module assigned to subscription plans. Please deactivate it instead."
    );
  }

  // Check if assigned to any organization overrides
  const orgModuleCount = await OrganizationModule.countDocuments({ moduleId: module._id });
  if (orgModuleCount > 0) {
    throw new ApiError(
      409,
      "Cannot physically delete a module with organization overrides. Please deactivate it instead."
    );
  }

  await Module.deleteOne({ _id: module._id });

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_DELETED",
    resource: "Module",
    resourceId: module._id,
    metadata: { moduleCode: module.moduleCode, name: module.name },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Module deleted successfully",
  });
});

// Organization Module Override Endpoints

export const organizationModules = asyncHandler(async (req, res) => {
  const modules = await getOrganizationModules(req.params.organizationId);
  res.status(200).json({ success: true, data: { modules } });
});

export const updateOrganizationModule = asyncHandler(async (req, res) => {
  const { organizationId } = req.params;
  const rawKey = req.params.moduleId || req.params.moduleKey || req.body.moduleId || req.body.moduleCode;

  if (!rawKey) {
    throw new ApiError(400, "moduleId or moduleCode is required");
  }

  const result = await updateModuleAccess({
    organizationId,
    moduleKey: rawKey,
    enabled: req.body.enabled,
    reason: req.body.reason,
    adminId: req.internalAdmin?._id,
  });

  await logAudit({
    userId: req.internalAdmin?._id,
    organizationId,
    action: "INTERNAL_ORG_MODULE_UPDATED",
    resource: "OrganizationModule",
    resourceId: result.access?._id,
    metadata: { key: rawKey, before: result.previous, after: result.access },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Organization module access updated.",
    data: { modules: result.modules },
  });
});

export const resetOrganizationModule = asyncHandler(async (req, res) => {
  const { organizationId } = req.params;
  const rawKey = req.params.moduleId || req.params.moduleKey;

  const result = await resetModuleAccess({
    organizationId,
    moduleKey: rawKey,
  });

  await logAudit({
    userId: req.internalAdmin?._id,
    organizationId,
    action: "INTERNAL_ORG_MODULE_RESET",
    resource: "OrganizationModule",
    metadata: { key: rawKey, before: result.previous },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Module access reset to subscription plan default.",
    data: { modules: result.modules },
  });
});

export const bulkUpdateOrganizationModules = asyncHandler(async (req, res) => {
  const { organizationId } = req.params;
  const result = await bulkUpdateModuleAccess({
    organizationId,
    modules: req.body.modules,
    adminId: req.internalAdmin?._id,
  });

  await logAudit({
    userId: req.internalAdmin?._id,
    organizationId,
    action: "INTERNAL_ORG_MODULES_BULK_UPDATED",
    resource: "OrganizationModule",
    metadata: { requested: req.body.modules },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Organization modules updated successfully.",
    data: { modules: result.modules },
  });
});
