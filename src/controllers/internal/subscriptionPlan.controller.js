import mongoose from "mongoose";
import Organization from "../../models/organization.model.js";
import { OrganizationSubscription } from "../../models/internal/organizationSubscription.model.js";
import { PromoCode } from "../../models/internal/promoCode.model.js";
import { PromoRedemption } from "../../models/internal/promoRedemption.model.js";
import { SubscriptionPlan } from "../../models/internal/subscriptionPlan.model.js";
import { Module } from "../../models/module.model.js";
import { PlanModule } from "../../models/planModule.model.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import { logAudit } from "../../services/audit.service.js";
import { normalizeModuleCode } from "../../services/moduleAccess.service.js";

/**
 * Helper to synchronize module entitlements for a subscription plan.
 */
export const syncPlanModules = async (planId, modulesInput, adminId = null) => {
  if (!Array.isArray(modulesInput) || modulesInput.length === 0) return [];

  const allModules = await Module.find().lean();
  const moduleByCodeOrId = new Map();
  for (const m of allModules) {
    moduleByCodeOrId.set(m._id.toString(), m);
    moduleByCodeOrId.set(m.moduleCode, m);
    moduleByCodeOrId.set(m.moduleCode.toLowerCase(), m);
  }

  const bulkOps = [];
  for (const item of modulesInput) {
    let raw = item;
    let enabled = true;

    if (typeof item === "object" && item !== null) {
      raw = item.moduleId || item.moduleCode || item._id || item.code;
      enabled = item.enabled !== undefined ? Boolean(item.enabled) : true;
    }

    if (!raw) continue;

    const module =
      moduleByCodeOrId.get(raw.toString()) ||
      moduleByCodeOrId.get(String(raw).trim().toUpperCase());
    if (!module) continue;

    bulkOps.push({
      updateOne: {
        filter: { planId, moduleId: module._id },
        update: {
          $set: {
            enabled,
            updatedBy: adminId,
          },
          $setOnInsert: {
            createdBy: adminId,
          },
        },
        upsert: true,
      },
    });
  }

  if (bulkOps.length > 0) {
    await PlanModule.bulkWrite(bulkOps);
  }

  const assignedPlanModules = await PlanModule.find({ planId })
    .populate("moduleId", "name moduleCode route icon category placement status isCore isPremium")
    .lean();

  return assignedPlanModules.map((pm) => ({
    planModuleId: pm._id,
    moduleId: pm.moduleId?._id || pm.moduleId,
    moduleCode: pm.moduleId?.moduleCode,
    name: pm.moduleId?.name,
    category: pm.moduleId?.category,
    route: pm.moduleId?.route,
    placement: pm.moduleId?.placement,
    enabled: pm.enabled,
  }));
};

/**
 * POST /api/v1/internal/subscription-plans
 * Create a new subscription plan with optional selected modules array.
 */
export const createPlan = asyncHandler(async (req, res) => {
  const { modules, ...planData } = req.body;
  const adminId = req.internalAdmin?._id || null;

  if (!planData.name || !planData.code) {
    throw new ApiError(400, "Plan name and code are required");
  }

  const existingCode = await SubscriptionPlan.findOne({
    code: planData.code.trim().toUpperCase(),
  });
  if (existingCode) {
    throw new ApiError(409, `Subscription plan with code '${planData.code}' already exists`);
  }

  const plan = await SubscriptionPlan.create({
    ...planData,
    code: planData.code.trim().toUpperCase(),
    createdBy: adminId,
    updatedBy: adminId,
  });

  let configuredModules = [];
  if (Array.isArray(modules) && modules.length > 0) {
    configuredModules = await syncPlanModules(plan._id, modules, adminId);
  }

  await logAudit({
    userId: adminId,
    action: "INTERNAL_PLAN_CREATED",
    resource: "SubscriptionPlan",
    resourceId: plan._id,
    metadata: {
      plan: { name: plan.name, code: plan.code },
      modulesCount: configuredModules.filter((m) => m.enabled).length,
    },
    req,
  });

  res.status(201).json({
    success: true,
    message: "Subscription plan created successfully",
    data: {
      plan,
      modules: configuredModules,
    },
  });
});

/**
 * GET /api/v1/internal/subscription-plans
 * Lists all subscription plans with enabled module count.
 */
export const listPlans = asyncHandler(async (req, res) => {
  const filter = req.query.status ? { status: req.query.status } : {};
  const [plans, planModules] = await Promise.all([
    SubscriptionPlan.find(filter).sort({ sortOrder: 1, createdAt: -1 }).lean(),
    PlanModule.find({ enabled: true }).select("planId moduleId").lean(),
  ]);

  const planCountMap = new Map();
  for (const pm of planModules) {
    const key = pm.planId.toString();
    planCountMap.set(key, (planCountMap.get(key) || 0) + 1);
  }

  const enrichedPlans = plans.map((p) => ({
    ...p,
    enabledModulesCount: planCountMap.get(p._id.toString()) || 0,
  }));

  res.json({ success: true, data: { plans: enrichedPlans } });
});

/**
 * GET /api/v1/internal/subscription-plans/:id
 * Get single plan details along with full list of modules and their enabled state for this plan.
 */
export const getPlan = asyncHandler(async (req, res) => {
  const plan = await SubscriptionPlan.findById(req.params.id).lean();
  if (!plan) throw new ApiError(404, "Plan not found");

  const [allModules, planModules] = await Promise.all([
    Module.find().sort({ displayOrder: 1, name: 1 }).lean(),
    PlanModule.find({ planId: plan._id }).lean(),
  ]);

  const planModuleMap = new Map(
    planModules.map((pm) => [pm.moduleId.toString(), Boolean(pm.enabled)])
  );

  const modules = allModules.map((module) => ({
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
    enabled: planModuleMap.has(module._id.toString())
      ? planModuleMap.get(module._id.toString())
      : Boolean(module.isCore),
  }));

  res.json({
    success: true,
    data: {
      plan: {
        ...plan,
        modules,
      },
    },
  });
});

/**
 * PATCH /api/v1/internal/subscription-plans/:id
 * Update plan details and optionally synchronize assigned modules.
 */
export const updatePlan = asyncHandler(async (req, res) => {
  const { modules, ...planData } = req.body;
  const adminId = req.internalAdmin?._id || null;
  delete planData.createdBy;

  if (planData.code) {
    planData.code = planData.code.trim().toUpperCase();
  }

  const plan = await SubscriptionPlan.findByIdAndUpdate(
    req.params.id,
    { ...planData, updatedBy: adminId },
    { new: true, runValidators: true }
  ).lean();

  if (!plan) throw new ApiError(404, "Plan not found");

  let configuredModules = null;
  if (Array.isArray(modules)) {
    configuredModules = await syncPlanModules(plan._id, modules, adminId);
  }

  await logAudit({
    userId: adminId,
    action: "INTERNAL_PLAN_UPDATED",
    resource: "SubscriptionPlan",
    resourceId: plan._id,
    metadata: {
      plan: { name: plan.name, code: plan.code },
      updatedFields: Object.keys(planData),
      modulesUpdated: Array.isArray(modules),
    },
    req,
  });

  res.json({
    success: true,
    message: "Subscription plan updated successfully",
    data: {
      plan,
      ...(configuredModules ? { modules: configuredModules } : {}),
    },
  });
});

export const updatePlanStatus = updatePlan;

/**
 * DELETE /api/v1/internal/subscription-plans/:id
 * Delete a plan and clean up associated subscriptions/promo codes.
 */
export const deletePlan = asyncHandler(async (req, res) => {
  const session = await mongoose.startSession();
  let deletedSubscriptions = 0;
  let affectedOrganizations = 0;
  let plan;

  try {
    await session.withTransaction(async () => {
      plan = await SubscriptionPlan.findById(req.params.id).session(session);
      if (!plan) throw new ApiError(404, "Plan not found");

      const subscriptions = await OrganizationSubscription.find({ planId: plan._id })
        .select("_id organizationId")
        .session(session)
        .lean();
      const subscriptionIds = subscriptions.map((subscription) => subscription._id);

      if (subscriptionIds.length) {
        await PromoRedemption.deleteMany({ subscriptionId: { $in: subscriptionIds } }, { session });
        const organizationResult = await Organization.updateMany(
          { currentSubscriptionId: { $in: subscriptionIds } },
          {
            $set: {
              currentSubscriptionId: null,
              platformStatus: "pending",
              subscriptionStatus: "inactive",
              subscriptionExpiresAt: null,
            },
          },
          { session }
        );
        affectedOrganizations = organizationResult.modifiedCount;
        const subscriptionResult = await OrganizationSubscription.deleteMany(
          { _id: { $in: subscriptionIds } },
          { session }
        );
        deletedSubscriptions = subscriptionResult.deletedCount;
      }

      await PromoCode.updateMany(
        { applicablePlanIds: plan._id },
        { $pull: { applicablePlanIds: plan._id } },
        { session }
      );
      await PlanModule.deleteMany({ planId: plan._id }, { session });
      await SubscriptionPlan.deleteOne({ _id: plan._id }, { session });
    });
  } finally {
    await session.endSession();
  }

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_PLAN_DELETED",
    resource: "SubscriptionPlan",
    resourceId: plan._id,
    metadata: { plan: { name: plan.name, code: plan.code }, deletedSubscriptions, affectedOrganizations },
    req,
  });

  res.json({
    success: true,
    message: "Subscription plan and associated subscriptions deleted successfully",
    data: { deletedSubscriptions, affectedOrganizations },
  });
});
