import Organization from "../../models/organization.model.js";
import { User } from "../../models/user.model.js";
import { Role } from "../../models/role.model.js";
import { createDefaultRolesForOrganization } from "../org.controller.js";
import { generateActivationCode, generateOrgCode } from "../../utils/generateOrgCode.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import { logAudit } from "../../services/audit.service.js";
import { Employee } from "../../models/employee.model.js";
import { OrganizationSubscription } from "../../models/internal/organizationSubscription.model.js";
import { SubscriptionEvent } from "../../models/internal/subscriptionEvent.model.js";
import { getEffectiveSubscription } from "../../services/internal/entitlement.service.js";
import { provisionFreeSubscription } from "../../services/internal/freeSubscription.service.js";

const ownerFields = "name email isActive lastLoginAt createdAt";

const organizationPayload = (organization) => ({
  id: organization._id,
  name: organization.name,
  displayName: organization.displayName,
  legalName: organization.legalName,
  orgCode: organization.orgCode,
  industry: organization.industry,
  companySize: organization.companySize,
  foundedYear: organization.foundedYear,
  description: organization.description,
  businessEmail: organization.businessEmail,
  phone: organization.phone,
  website: organization.website,
  linkedIn: organization.linkedIn,
  registrationNumber: organization.registrationNumber,
  gstNumber: organization.gstNumber,
  panNumber: organization.panNumber,
  legalStructure: organization.legalStructure,
  logoUrl: organization.logoUrl,
  coverImageUrl: organization.coverImageUrl,
  isVerified: organization.isVerified,
  plan: organization.plan,
  subscriptionKey: organization.subscriptionKey,
  subscriptionStatus: organization.subscriptionStatus,
  activationCode: organization.activationCode,
  activationCodeUsed: organization.activationCodeUsed,
  expiresAt: organization.expiresAt,
  subscriptionExpiresAt: organization.subscriptionExpiresAt,
  owner: organization.ownerId ? {
    id: organization.ownerId._id,
    name: organization.ownerId.name,
    email: organization.ownerId.email,
    isActive: organization.ownerId.isActive,
    lastLoginAt: organization.ownerId.lastLoginAt,
    createdAt: organization.ownerId.createdAt,
  } : null,
  createdAt: organization.createdAt,
  updatedAt: organization.updatedAt,
});

export const createOrganization = asyncHandler(async (req, res) => {
  const { orgName, adminName, adminEmail, adminPassword, plan = "free", subscriptionKey } = req.body;
  const email = adminEmail.toLowerCase().trim();

  if (await User.exists({ email })) {
    throw new ApiError(409, "An account with this email already exists");
  }

  const organization = await Organization.create({
    name: orgName.trim(),
    orgCode: generateOrgCode(),
    activationCode: generateActivationCode(),
    subscriptionStatus: "inactive",
    subscriptionKey: subscriptionKey?.trim() || "Free Trial",
    plan,
  });

  let owner;
  try {
    const roles = await createDefaultRolesForOrganization(organization._id);
    const adminRole = roles.find((role) => role.name.toLowerCase() === "admin");
    if (!adminRole) throw new ApiError(500, "Failed to configure the organization Admin role");

    owner = await User.create({
      name: adminName.trim(),
      email,
      password: adminPassword,
      role: adminRole._id,
      organizationId: organization._id,
      isActive: true,
    });
    organization.ownerId = owner._id;
    await provisionFreeSubscription(organization._id);
    await organization.save();
  } catch (error) {
    await Promise.all([
      User.deleteMany({ organizationId: organization._id }),
      Role.deleteMany({ organizationId: organization._id }),
      OrganizationSubscription.deleteMany({ organizationId: organization._id }),
      Organization.findByIdAndDelete(organization._id),
    ]);
    throw error;
  }

  await logAudit({
    userId: req.user._id,
    organizationId: organization._id,
    action: "INTERNAL_ORG_CREATED",
    resource: "Organization",
    resourceId: organization._id,
    metadata: { orgName: organization.name, ownerEmail: owner.email },
    req,
  });

  await organization.populate({ path: "ownerId", select: ownerFields });
  res.status(201).json({
    success: true,
    message: "Organization created successfully.",
    data: { organization: organizationPayload(organization) },
  });
});

export const listOrganizations = asyncHandler(async (req, res) => {
  const page = Number(req.query.page || 1);
  const limit = Number(req.query.limit || 20);
  const filter = {};

  if (req.query.status) filter.subscriptionStatus = req.query.status;
  if (req.query.plan) filter.plan = req.query.plan;
  if (req.query.search) {
    const escaped = req.query.search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    filter.$or = [
      { name: { $regex: escaped, $options: "i" } },
      { orgCode: { $regex: escaped, $options: "i" } },
      { businessEmail: { $regex: escaped, $options: "i" } },
    ];
  }

  const [organizations, total] = await Promise.all([
    Organization.find(filter)
      .populate({ path: "ownerId", select: ownerFields })
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit),
    Organization.countDocuments(filter),
  ]);

  res.status(200).json({
    success: true,
    data: {
      organizations: organizations.map(organizationPayload),
      pagination: { page, limit, total, pages: Math.ceil(total / limit) },
    },
  });
});

export const getOrganization = asyncHandler(async (req, res) => {
  const organization = await Organization.findById(req.params.organizationId)
    .populate({ path: "ownerId", select: ownerFields });
  if (!organization) throw new ApiError(404, "Organization not found");

  const [users, roles, employeeCount, subscription, effectiveEntitlements, recentSubscriptionEvents] = await Promise.all([
    User.countDocuments({ organizationId: organization._id, isDeleted: false }),
    Role.countDocuments({ organizationId: organization._id }),
    Employee.countDocuments({ organizationId: organization._id, status: "active" }),
    OrganizationSubscription.findById(organization.currentSubscriptionId).populate("planId", "name code"),
    getEffectiveSubscription(organization._id),
    SubscriptionEvent.find({ organizationId: organization._id }).sort({ createdAt: -1 }).limit(20).lean(),
  ]);

  res.status(200).json({
    success: true,
    data: { organization: { ...organizationPayload(organization), platformStatus: organization.platformStatus, stats: { users, roles } }, employeeCount, subscription, effectiveEntitlements, promo: effectiveEntitlements.promotion, recentSubscriptionEvents },
  });
});

const changePlatformStatus = (status, action) => asyncHandler(async (req, res) => {
  const update = { platformStatus: status };
  if (status === "active") Object.assign(update, { activatedAt: new Date(), activatedBy: req.internalAdmin._id, suspendedAt: null, suspendedBy: null, suspensionReason: null });
  if (status === "suspended") Object.assign(update, { suspendedAt: new Date(), suspendedBy: req.internalAdmin._id, suspensionReason: req.body.reason });
  const organization = await Organization.findByIdAndUpdate(req.params.organizationId, update, { new: true, runValidators: true });
  if (!organization) throw new ApiError(404, "Organization not found");
  await logAudit({ action, resource: "Organization", resourceId: organization._id, organizationId: organization._id, metadata: { reason: req.body.reason }, req });
  res.json({ success: true, data: { organization } });
});
export const activateOrganization = changePlatformStatus("active", "INTERNAL_ORG_ACTIVATED");
export const suspendOrganization = changePlatformStatus("suspended", "INTERNAL_ORG_SUSPENDED");
export const reactivateOrganization = changePlatformStatus("active", "INTERNAL_ORG_REACTIVATED");
export const updateLimits = asyncHandler(async (req, res) => { const organization = await Organization.findById(req.params.organizationId); if (!organization?.currentSubscriptionId) throw new ApiError(404, "Subscription not found"); const subscription = await OrganizationSubscription.findByIdAndUpdate(organization.currentSubscriptionId, { $set: Object.fromEntries(Object.entries(req.body).map(([k,v]) => [`overrides.${k}`,v])) }, { new: true, runValidators: true }); await logAudit({ action: "INTERNAL_LIMIT_OVERRIDE_CHANGED", resource: "OrganizationSubscription", resourceId: subscription._id, organizationId: organization._id, req }); res.json({ success:true,data:{subscription} }); });
export const updateFeatures = asyncHandler(async (req, res) => { const organization = await Organization.findById(req.params.organizationId); if (!organization?.currentSubscriptionId) throw new ApiError(404, "Subscription not found"); const subscription = await OrganizationSubscription.findByIdAndUpdate(organization.currentSubscriptionId, { $set: { "overrides.enabledFeatures": req.body.enabledFeatures || [], "overrides.disabledFeatures": req.body.disabledFeatures || [] } }, { new: true, runValidators: true }); await logAudit({ action: "INTERNAL_FEATURE_OVERRIDE_CHANGED", resource: "OrganizationSubscription", resourceId: subscription._id, organizationId: organization._id, req }); res.json({ success:true,data:{subscription} }); });
