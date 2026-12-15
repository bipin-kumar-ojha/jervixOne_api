import mongoose from "mongoose";
import { SubscriptionPlan } from "../../models/internal/subscriptionPlan.model.js";
import { Module } from "../../models/module.model.js";
import { PlanModule } from "../../models/planModule.model.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import { logAudit } from "../../services/audit.service.js";
import { normalizeModuleCode } from "../../services/moduleAccess.service.js";

/**
 * GET /api/internal/plans/:planId/modules
 * Get all modules configured for a subscription plan (with full module details).
 */
export const getPlanModules = asyncHandler(async (req, res) => {
  const { planId } = req.params;

  const plan = await SubscriptionPlan.findById(planId).lean();
  if (!plan) {
    throw new ApiError(404, "Subscription plan not found");
  }

  const [allModules, planModules] = await Promise.all([
    Module.find().sort({ displayOrder: 1, name: 1 }).lean(),
    PlanModule.find({ planId }).lean(),
  ]);

  const planModuleMap = new Map(
    planModules.map((pm) => [pm.moduleId.toString(), pm])
  );

  const modules = allModules.map((module) => {
    const pm = planModuleMap.get(module._id.toString());
    return {
      moduleId: module._id,
      moduleCode: module.moduleCode,
      name: module.name,
      route: module.route,
      description: module.description,
      icon: module.icon,
      category: module.category,
      placement: module.placement || "sidebar",
      status: module.status,
      displayOrder: module.displayOrder,
      isCore: module.isCore,
      isPremium: module.isPremium,
      enabled: pm ? Boolean(pm.enabled) : false,
      planModuleId: pm?._id || null,
      updatedAt: pm?.updatedAt || null,
    };
  });


  res.status(200).json({
    success: true,
    data: {
      plan: {
        _id: plan._id,
        name: plan.name,
        code: plan.code,
        description: plan.description,
      },
      modules,
    },
  });
});

/**
 * POST /api/internal/plans/:planId/modules
 * Assign or update a module on a subscription plan.
 */
export const assignPlanModule = asyncHandler(async (req, res) => {
  const { planId } = req.params;
  const { moduleId, moduleCode, enabled = true } = req.body;

  const plan = await SubscriptionPlan.findById(planId);
  if (!plan) {
    throw new ApiError(404, "Subscription plan not found");
  }

  let module;
  if (moduleId && mongoose.Types.ObjectId.isValid(moduleId)) {
    module = await Module.findById(moduleId);
  } else if (moduleCode) {
    const normalized = normalizeModuleCode(moduleCode);
    module = await Module.findOne({ moduleCode: normalized });
  }

  if (!module) {
    throw new ApiError(404, "Module not found");
  }

  const planModule = await PlanModule.findOneAndUpdate(
    { planId: plan._id, moduleId: module._id },
    {
      $set: {
        enabled: Boolean(enabled),
        updatedBy: req.internalAdmin?._id || null,
      },
      $setOnInsert: {
        createdBy: req.internalAdmin?._id || null,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_PLAN_MODULE_UPDATED",
    resource: "PlanModule",
    resourceId: planModule._id,
    metadata: {
      planId: plan._id,
      planCode: plan.code,
      moduleCode: module.moduleCode,
      enabled: planModule.enabled,
    },
    req,
  });

  res.status(200).json({
    success: true,
    message: `Module '${module.name}' successfully ${planModule.enabled ? "enabled" : "disabled"} for plan '${plan.name}'.`,
    data: { planModule },
  });
});

/**
 * PUT /api/internal/plans/:planId/modules/:moduleId
 * Update module enabled status on a plan.
 */
export const updatePlanModule = asyncHandler(async (req, res) => {
  const { planId, moduleId } = req.params;
  const { enabled } = req.body;

  if (enabled === undefined) {
    throw new ApiError(400, "enabled (boolean) is required");
  }

  const plan = await SubscriptionPlan.findById(planId);
  if (!plan) {
    throw new ApiError(404, "Subscription plan not found");
  }

  const isMongoId = mongoose.Types.ObjectId.isValid(moduleId);
  let module;
  if (isMongoId) {
    module = await Module.findById(moduleId);
  } else {
    module = await Module.findOne({ moduleCode: normalizeModuleCode(moduleId) });
  }

  if (!module) {
    throw new ApiError(404, "Module not found");
  }

  const planModule = await PlanModule.findOneAndUpdate(
    { planId: plan._id, moduleId: module._id },
    {
      $set: {
        enabled: Boolean(enabled),
        updatedBy: req.internalAdmin?._id || null,
      },
      $setOnInsert: {
        createdBy: req.internalAdmin?._id || null,
      },
    },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_PLAN_MODULE_UPDATED",
    resource: "PlanModule",
    resourceId: planModule._id,
    metadata: {
      planId: plan._id,
      moduleCode: module.moduleCode,
      enabled: planModule.enabled,
    },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Plan module assignment updated successfully",
    data: { planModule },
  });
});

/**
 * DELETE /api/internal/plans/:planId/modules/:moduleId
 * Remove a module from a plan.
 */
export const removePlanModule = asyncHandler(async (req, res) => {
  const { planId, moduleId } = req.params;

  const plan = await SubscriptionPlan.findById(planId);
  if (!plan) {
    throw new ApiError(404, "Subscription plan not found");
  }

  const isMongoId = mongoose.Types.ObjectId.isValid(moduleId);
  let module;
  if (isMongoId) {
    module = await Module.findById(moduleId);
  } else {
    module = await Module.findOne({ moduleCode: normalizeModuleCode(moduleId) });
  }

  if (!module) {
    throw new ApiError(404, "Module not found");
  }

  const deleted = await PlanModule.findOneAndDelete({
    planId: plan._id,
    moduleId: module._id,
  });

  if (!deleted) {
    throw new ApiError(404, "Plan module assignment not found");
  }

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_PLAN_MODULE_REMOVED",
    resource: "PlanModule",
    resourceId: deleted._id,
    metadata: { planId: plan._id, moduleCode: module.moduleCode },
    req,
  });

  res.status(200).json({
    success: true,
    message: `Module '${module.name}' removed from plan '${plan.name}'.`,
  });
});

/**
 * PUT /api/internal/plans/:planId/modules
 * Bulk update/sync modules on a subscription plan.
 */
export const bulkUpdatePlanModules = asyncHandler(async (req, res) => {
  const { planId } = req.params;
  const { modules } = req.body;

  if (!Array.isArray(modules)) {
    throw new ApiError(400, "modules must be an array of module assignments");
  }

  const plan = await SubscriptionPlan.findById(planId);
  if (!plan) {
    throw new ApiError(404, "Subscription plan not found");
  }

  const allModules = await Module.find().lean();
  const moduleByCodeOrId = new Map();
  for (const m of allModules) {
    moduleByCodeOrId.set(m._id.toString(), m);
    moduleByCodeOrId.set(m.moduleCode, m);
  }

  const bulkOps = [];
  for (const item of modules) {
    const raw = item.moduleId || item.moduleCode;
    const module = moduleByCodeOrId.get(raw?.toString()) || moduleByCodeOrId.get(normalizeModuleCode(raw));
    if (!module) {
      throw new ApiError(404, `Module '${raw}' not found`);
    }

    bulkOps.push({
      updateOne: {
        filter: { planId: plan._id, moduleId: module._id },
        update: {
          $set: {
            enabled: Boolean(item.enabled),
            updatedBy: req.internalAdmin?._id || null,
          },
          $setOnInsert: {
            createdBy: req.internalAdmin?._id || null,
          },
        },
        upsert: true,
      },
    });
  }

  if (bulkOps.length > 0) {
    await PlanModule.bulkWrite(bulkOps);
  }

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_PLAN_MODULES_BULK_UPDATED",
    resource: "PlanModule",
    metadata: { planId: plan._id, count: bulkOps.length },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Plan modules updated successfully",
  });
});
