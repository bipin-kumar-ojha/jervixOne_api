import mongoose from "mongoose";
import Organization from "../models/organization.model.js";
import { User } from "../models/user.model.js";
import { Module } from "../models/module.model.js";
import { ModuleCategory } from "../models/moduleCategory.model.js";
import { PlanModule } from "../models/planModule.model.js";

import { OrganizationModule } from "../models/organizationModule.model.js";
import { SubscriptionPlan } from "../models/internal/subscriptionPlan.model.js";
import { OrganizationSubscription } from "../models/internal/organizationSubscription.model.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Normalizes input module code to uppercase trimmed string.
 */
export const normalizeModuleCode = (code = "") => String(code).trim().toUpperCase();

/**
 * Returns dynamic module catalog directly from database.
 */
export const ensureModuleCatalog = async () => {
  return Module.find().sort({ displayOrder: 1, name: 1 }).lean();
};


const requireOrganization = async (organizationId) => {
  const exists = await Organization.exists({ _id: organizationId });
  if (!exists) throw new ApiError(404, "Organization not found");
};

/**
 * Resolves active subscription and plan for an organization.
 */
export const getOrganizationActivePlan = async (organizationId) => {
  const org = await Organization.findById(organizationId)
    .select("currentSubscriptionId platformStatus plan")
    .lean();

  if (!org) return null;

  let subscription = null;
  if (org.currentSubscriptionId) {
    subscription = await OrganizationSubscription.findById(org.currentSubscriptionId)
      .populate("planId")
      .lean();
  }

  if (!subscription || !["trial", "active", "past_due"].includes(subscription.status)) {
    subscription = await OrganizationSubscription.findOne({
      organizationId,
      status: { $in: ["trial", "active", "past_due"] },
    })
      .populate("planId")
      .sort({ createdAt: -1 })
      .lean();
  }

  if (subscription?.planId) {
    return subscription.planId;
  }

  // Fallback to Free or Launch Plan if registered under org.plan
  const planCode = org.plan === "pro" ? "JERVIXONE_LAUNCH" : "FREE";
  return SubscriptionPlan.findOne({ code: planCode, status: "active" }).lean();
};

/**
 * Returns all modules and effective access state for an organization.
 */
export const getOrganizationModules = async (organizationId) => {
  await requireOrganization(organizationId);

  const [modules, categories, plan, overrides] = await Promise.all([
    Module.find().sort({ displayOrder: 1, name: 1 }).lean(),
    ModuleCategory.find().sort({ displayOrder: 1, name: 1 }).lean(),
    getOrganizationActivePlan(organizationId),
    OrganizationModule.find({ organizationId }).lean(),
  ]);

  const categoryLookup = new Map();
  for (const cat of categories) {
    categoryLookup.set(cat._id.toString(), cat);
    categoryLookup.set(cat.name.toLowerCase(), cat);
    if (cat.categoryKey) {
      categoryLookup.set(cat.categoryKey.toUpperCase(), cat);
    }
  }

  let planModules = [];
  if (plan?._id) {
    planModules = await PlanModule.find({ planId: plan._id }).lean();
  }

  const planModuleMap = new Map(
    planModules.map((pm) => [pm.moduleId.toString(), pm.enabled])
  );
  const overrideMap = new Map(
    overrides.map((om) => [om.moduleId.toString(), om])
  );

  const now = new Date();

  return modules.map((module) => {
    const moduleIdStr = module._id.toString();
    const isGloballyActive = module.status === "active";
    const planEnabled = planModuleMap.has(moduleIdStr)
      ? Boolean(planModuleMap.get(moduleIdStr))
      : (Boolean(module.isCore) || !module.isPremium);

    const override = overrideMap.get(moduleIdStr);
    const isOverrideValid =
      override && (!override.expiresAt || new Date(override.expiresAt) > now);

    let effectiveEnabled = false;
    let source = "plan";
    let reason = "";

    if (isOverrideValid) {
      source = "override";
      reason = override.reason || "";
      effectiveEnabled = isGloballyActive && Boolean(override.enabled);
    } else {
      source = "plan";
      effectiveEnabled = isGloballyActive && planEnabled;
    }

    const catIdStr = module.categoryId ? module.categoryId.toString() : null;
    const catObj = (catIdStr && categoryLookup.get(catIdStr)) ||
      (module.category && categoryLookup.get(module.category.toLowerCase())) ||
      null;

    const resolvedCategoryName = catObj?.name || module.category || "General";
    const resolvedCategoryKey = catObj?.categoryKey || (catObj?.name ? catObj.name.toUpperCase().replace(/\s+/g, "_") : "GENERAL");
    const resolvedCategoryOrder = catObj?.displayOrder ?? 999;
    const resolvedCategoryIcon = catObj?.icon || "folder";

    return {
      moduleId: module._id,
      moduleCode: module.moduleCode,
      name: module.name,
      route: module.route,
      description: module.description,
      icon: module.icon,
      categoryId: catObj?._id || module.categoryId || null,
      category: resolvedCategoryName,
      categoryName: resolvedCategoryName,
      categoryKey: resolvedCategoryKey,
      categoryIcon: resolvedCategoryIcon,
      categoryOrder: resolvedCategoryOrder,
      placement: module.placement || "sidebar",
      status: module.status,
      displayOrder: module.displayOrder,
      isCore: module.isCore,
      isPremium: module.isPremium,
      metadata: module.metadata || {},
      planEnabled,
      overrideEnabled: isOverrideValid ? override.enabled : null,
      effectiveEnabled,
      source,
      reason,
      expiresAt: override?.expiresAt || null,
      updatedAt: override?.updatedAt || module.updatedAt,
    };
  });
};



/**
 * Resolves potential candidate module codes from a given raw code or alias.
 */
export const resolveModuleCandidates = (rawCode = "") => {
  const code = String(rawCode).trim();
  const normalized = normalizeModuleCode(code);
  const aliases = {
    LEAVE: ["LEAVE_MANAGEMENT", "LEAVE", "LEAVES"],
    LEAVES: ["LEAVE_MANAGEMENT", "LEAVE", "LEAVES"],
    LEAVE_MANAGEMENT: ["LEAVE_MANAGEMENT", "LEAVE", "LEAVES"],
    USERS_ROLES: ["USERS", "ROLES", "USERS_ROLES"],
    ORGANIZATION_STRUCTURE: ["DEPARTMENTS", "DESIGNATIONS", "TEAMS", "ORGANIZATION_STRUCTURE"],
    INVOICE: ["INVOICE", "INVOICES"],
    INVOICES: ["INVOICE", "INVOICES"],
    PAYROLL: ["PAYROLL", "PAYSLIPS", "SALARY_COMPONENTS", "SALARY_TEMPLATES"],
    PAYSLIP: ["PAYSLIPS", "PAYSLIP", "PAYROLL"],
    PAYSLIPS: ["PAYSLIPS", "PAYSLIP", "PAYROLL"],
    SUPPORT: ["SUPPORT", "SUPPORT_TICKETS"],
    SUPPORT_TICKETS: ["SUPPORT", "SUPPORT_TICKETS"],
    PROJECTS: ["PROJECTS", "TASKS", "TIMESHEETS"],
    HOLIDAYS: ["HOLIDAYS", "HOLIDAY"],
    COMPANY_PROFILE: ["COMPANY_PROFILE", "COMPANY"],
    ATTENDANCE: ["ATTENDANCE"],
    EMPLOYEES: ["EMPLOYEES", "EMPLOYEE"],
    DEPARTMENTS: ["DEPARTMENTS", "DEPARTMENT"],
    DESIGNATIONS: ["DESIGNATIONS", "DESIGNATION"],
    TEAMS: ["TEAMS", "TEAM"],
  };

  const candidates = new Set([normalized, code.toUpperCase()]);
  if (aliases[normalized]) {
    for (const a of aliases[normalized]) {
      candidates.add(a);
    }
  }
  return Array.from(candidates);
};

/**
 * Finds a module in the database by its moduleCode, known alias, route, or name.
 */
export const findModuleByCodeOrAlias = async (rawModuleCode) => {
  if (!rawModuleCode) return null;
  const candidates = resolveModuleCandidates(rawModuleCode);
  const cleanRoute = String(rawModuleCode).trim().replace(/^\//, "");

  let module = await Module.findOne({
    $or: [
      { moduleCode: { $in: candidates } },
      { route: `/${cleanRoute.toLowerCase()}` },
      { name: { $regex: new RegExp(`^${rawModuleCode.trim()}$`, "i") } },
    ],
  }).lean();

  return module;
};

/**
 * Evaluates whether an organization has access to a specific module.
 */
export const hasModuleAccess = async (organizationId, rawModuleCode) => {
  if (!organizationId || !rawModuleCode) return false;

  const module = await findModuleByCodeOrAlias(rawModuleCode);

  // If module is not found or not globally active, deny access immediately
  if (!module || module.status !== "active") {
    return false;
  }

  const now = new Date();

  // Check organization override first
  const override = await OrganizationModule.findOne({
    organizationId,
    moduleId: module._id,
  }).lean();

  if (override && (!override.expiresAt || new Date(override.expiresAt) > now)) {
    return Boolean(override.enabled);
  }

  // Check plan assignment
  const plan = await getOrganizationActivePlan(organizationId);
  if (!plan?._id) {
    return Boolean(module.isCore) || !module.isPremium;
  }

  const planModule = await PlanModule.findOne({
    planId: plan._id,
    moduleId: module._id,
  }).lean();

  if (planModule) {
    return Boolean(planModule.enabled);
  }

  return Boolean(module.isCore) || !module.isPremium;
};

/**
 * Returns detailed access evaluation for a module.
 */
export const getModuleAccess = async (organizationId, rawModuleCode) => {
  await requireOrganization(organizationId);
  const module = await findModuleByCodeOrAlias(rawModuleCode);

  if (!module) {
    throw new ApiError(404, `Module '${rawModuleCode}' not found`);
  }

  if (module.status !== "active") {
    return {
      accessible: false,
      reason: `Module is currently ${module.status}`,
      source: "global_status",
      module,
    };
  }

  const now = new Date();
  const override = await OrganizationModule.findOne({
    organizationId,
    moduleId: module._id,
  }).lean();

  if (override && (!override.expiresAt || new Date(override.expiresAt) > now)) {
    return {
      accessible: Boolean(override.enabled),
      reason: override.reason || (override.enabled ? "Granted via organization override" : "Revoked via organization override"),
      source: "override",
      module,
      expiresAt: override.expiresAt,
    };
  }

  const plan = await getOrganizationActivePlan(organizationId);
  if (!plan) {
    const defaultAccess = Boolean(module.isCore) || !module.isPremium;
    return {
      accessible: defaultAccess,
      reason: defaultAccess ? "Standard plan access" : "Requires subscription plan upgrade",
      source: "plan",
      module,
    };
  }

  const planModule = await PlanModule.findOne({
    planId: plan._id,
    moduleId: module._id,
  }).lean();

  const isEnabled = planModule ? Boolean(planModule.enabled) : (Boolean(module.isCore) || !module.isPremium);

  return {
    accessible: isEnabled,
    reason: isEnabled
      ? `Included in subscription plan: ${plan.name}`
      : `Not included in subscription plan: ${plan.name}`,
    source: "plan",
    module,
  };
};

/**
 * Returns list of active modules accessible to a specific user within an organization (combines org access + user RBAC).
 */
export const getUserAccessibleModules = async (userId, organizationId) => {
  await requireOrganization(organizationId);

  const user = await User.findById(userId)
    .select("role organizationId isDeleted isActive")
    .populate("role", "name permissions isSystem")
    .lean();

  if (!user || user.isDeleted || !user.isActive) {
    throw new ApiError(401, "User not found or inactive");
  }

  const effectiveModules = await getOrganizationModules(organizationId);
  const enabledOrgModules = effectiveModules.filter((m) => m.effectiveEnabled);

  const roleName = user.role?.name?.toLowerCase();
  const isSuperAdmin = Boolean(
    user.role?.isSystem ||
      roleName === "super admin" ||
      roleName === "superadmin" ||
      roleName === "admin" ||
      roleName === "owner"
  );

  const userPermissions = new Set(user.role?.permissions || []);

  const accessibleModules = enabledOrgModules.filter((module) => {
    if (isSuperAdmin) return true;

    // Check if module specifies requiredPermissions in its metadata
    const explicitPermissions = module.metadata?.requiredPermissions;
    if (Array.isArray(explicitPermissions) && explicitPermissions.length > 0) {
      return explicitPermissions.some((perm) => userPermissions.has(perm));
    }

    // Dynamic permission check: <moduleCode>.view or any permission matching <moduleCode>.*
    const codeLower = module.moduleCode.toLowerCase();
    const hasModuleView = userPermissions.has(`${codeLower}.view`) || userPermissions.has(`${codeLower}:view`);
    if (hasModuleView) return true;

    const hasAnyModulePerm = [...userPermissions].some((p) =>
      p.toLowerCase().startsWith(`${codeLower}.`) || p.toLowerCase().startsWith(`${codeLower}:`)
    );
    if (hasAnyModulePerm) return true;

    // If no permission requirement configured, it is accessible to all organization members
    return true;
  });



  return accessibleModules.map((m) => ({
    moduleId: m.moduleId,
    moduleCode: m.moduleCode,
    name: m.name,
    route: m.route,
    description: m.description,
    icon: m.icon,
    categoryId: m.categoryId || null,
    category: m.categoryName || m.category || "General",
    categoryName: m.categoryName || m.category || "General",
    categoryKey: m.categoryKey || "GENERAL",
    categoryIcon: m.categoryIcon || "folder",
    categoryOrder: m.categoryOrder ?? 0,
    placement: m.placement || "sidebar",
    displayOrder: m.displayOrder,
    isCore: m.isCore,
    isPremium: m.isPremium,
  }));

};

/**
 * Returns accessible modules grouped by active ModuleCategory in drag-and-drop order.
 */
export const getUserAccessibleCategories = async (userId, organizationId) => {
  const accessibleModules = await getUserAccessibleModules(userId, organizationId);
  const categories = await ModuleCategory.find({ status: "active" })
    .sort({ displayOrder: 1, name: 1 })
    .lean();

  const categoryMap = new Map();
  for (const cat of categories) {
    categoryMap.set(cat._id.toString(), {
      _id: cat._id,
      name: cat.name,
      categoryName: cat.name,
      categoryKey: cat.categoryKey,
      icon: cat.icon,
      placement: cat.placement,
      displayOrder: cat.displayOrder,
      modules: [],
    });
  }

  const unassigned = [];

  for (const mod of accessibleModules) {
    const catId = mod.categoryId ? mod.categoryId.toString() : null;
    if (catId && categoryMap.has(catId)) {
      categoryMap.get(catId).modules.push(mod);
    } else {
      const matchByName = categories.find(
        (c) => c.name.toLowerCase() === (mod.categoryName || mod.category || "").toLowerCase()
      );
      if (matchByName) {
        categoryMap.get(matchByName._id.toString()).modules.push(mod);
      } else {
        unassigned.push(mod);
      }
    }
  }

  const result = Array.from(categoryMap.values())
    .filter((c) => c.modules.length > 0)
    .map((c) => ({
      ...c,
      modules: c.modules.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
    }));

  if (unassigned.length > 0) {
    result.push({
      _id: null,
      name: "Other",
      categoryName: "Other",
      categoryKey: "OTHER",
      icon: "layers",
      placement: "sidebar",
      displayOrder: 999,
      modules: unassigned.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
    });
  }


  return result.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0));
};


/**
 * Legacy compatibility functions for existing internal controller/tests.
 */
export const isModuleEnabled = async (organizationId, moduleKey) => {
  return hasModuleAccess(organizationId, moduleKey);
};

export const getEffectiveModules = async (organizationId) => {
  const modules = await getOrganizationModules(organizationId);
  return modules.map((m) => ({
    key: m.moduleCode.toLowerCase(),
    moduleCode: m.moduleCode,
    name: m.name,
    description: m.description,
    placement: m.placement || "sidebar",
    enabled: m.effectiveEnabled,
    defaultEnabled: m.planEnabled,
    source: m.source,
    reason: m.reason,
    dependencies: [],
    displayOrder: m.displayOrder,
    updatedAt: m.updatedAt,
    updatedBy: null,
  }));
};


export const updateModuleAccess = async ({ organizationId, moduleKey, enabled, reason, adminId }) => {
  await requireOrganization(organizationId);
  const normalized = normalizeModuleCode(moduleKey);
  let module = await Module.findOne({
    $or: [{ moduleCode: normalized }, { moduleCode: moduleKey.toUpperCase() }],
  });

  if (!module) {
    await ensureModuleCatalog();
    module = await Module.findOne({
      $or: [{ moduleCode: normalized }, { moduleCode: moduleKey.toUpperCase() }],
    });
  }

  if (!module) throw new ApiError(404, "Module not found");

  const previous = await OrganizationModule.findOne({ organizationId, moduleId: module._id }).lean();
  const access = await OrganizationModule.findOneAndUpdate(
    { organizationId, moduleId: module._id },
    { $set: { enabled, reason: reason?.trim() || "", updatedBy: adminId } },
    { new: true, upsert: true, setDefaultsOnInsert: true }
  ).lean();

  return { previous, access, modules: await getEffectiveModules(organizationId) };
};

export const resetModuleAccess = async ({ organizationId, moduleKey }) => {
  await requireOrganization(organizationId);
  const normalized = normalizeModuleCode(moduleKey);
  const module = await Module.findOne({
    $or: [{ moduleCode: normalized }, { moduleCode: moduleKey.toUpperCase() }],
  });

  if (!module) throw new ApiError(404, "Module not found");

  const deleted = await OrganizationModule.findOneAndDelete({
    organizationId,
    moduleId: module._id,
  }).lean();

  if (!deleted) throw new ApiError(404, "Module override not found");
  return { previous: deleted, modules: await getEffectiveModules(organizationId) };
};

export const bulkUpdateModuleAccess = async ({ organizationId, modules, adminId }) => {
  await requireOrganization(organizationId);
  await ensureModuleCatalog();

  for (const item of modules) {
    const normalized = normalizeModuleCode(item.moduleCode || item.moduleKey);
    const module = await Module.findOne({
      $or: [{ moduleCode: normalized }, { moduleCode: (item.moduleCode || item.moduleKey).toUpperCase() }],
    });
    if (!module) {
      throw new ApiError(404, `Module '${item.moduleCode || item.moduleKey}' not found`);
    }

    await OrganizationModule.findOneAndUpdate(
      { organizationId, moduleId: module._id },
      {
        $set: {
          enabled: item.enabled,
          reason: item.reason?.trim() || "",
          updatedBy: adminId,
        },
      },
      { upsert: true, setDefaultsOnInsert: true }
    );
  }

  return { modules: await getEffectiveModules(organizationId) };
};
