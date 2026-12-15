import { User } from "../models/user.model.js";
import { Employee } from "../models/employee.model.js";
import { OrganizationSubscription } from "../models/internal/organizationSubscription.model.js";
import { SubscriptionPlan } from "../models/internal/subscriptionPlan.model.js";
import { getEffectiveSubscription } from "../services/internal/entitlement.service.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";

const toUsage = (current, limit) => {
  const hasLimit = Number.isFinite(limit);
  const remaining = hasLimit ? Math.max(limit - current, 0) : null;

  return {
    current,
    limit: hasLimit ? limit : null,
    remaining,
    percentage: hasLimit && limit > 0 ? Math.min(Math.round((current / limit) * 100), 100) : null,
  };
};

// GET /api/v1/subscription/me
// Returns only the authenticated user's organization subscription and entitlements.
export const getMySubscription = asyncHandler(async (req, res) => {
  if (!req.user.organizationId) {
    throw new ApiError(403, "An organization account is required to view subscription details.");
  }

  const [value, activeUserCount, activeEmployeeCount] = await Promise.all([
    getEffectiveSubscription(req.user.organizationId),
    User.countDocuments({
      organizationId: req.user.organizationId,
      isActive: true,
      isDeleted: false,
    }),
    Employee.countDocuments({
      organizationId: req.user.organizationId,
      status: "active",
    }),
  ]);

  const userLimit = value.limits?.maxEmployees;

  res.json({
    success: true,
    data: {
      subscriptionId: value.subscriptionId || null,
      status: value.subscriptionStatus || null,
      plan: value.plan
        ? {
            ...value.plan,
            basePrice: value.basePrice,
          }
        : null,
      billing: {
        currency: value.currency || null,
        basePrice: value.basePrice ?? null,
        effectivePrice: value.effectivePrice ?? null,
        billingCycle: value.billingCycle || null,
        autoRenew: value.autoRenew ?? false,
        subscriptionStartAt: value.subscriptionStartAt || null,
        subscriptionEndAt: value.subscriptionEndAt || null,
        nextRenewalDate: value.nextBillingDate || null,
        trialStartAt: value.trialStartAt || null,
        trialEndAt: value.trialEndAt || null,
        gracePeriodEndAt: value.gracePeriodEndAt || null,
      },
      limits: {
        users: userLimit ?? null,
        employees: userLimit ?? null,
        storageGB: value.limits?.storageGB ?? null,
        socialAccounts: value.limits?.socialAccounts ?? null,
      },
      usage: {
        users: toUsage(activeUserCount, userLimit),
        employees: toUsage(activeEmployeeCount, userLimit),
      },
      features: value.features || [],
      promotion: value.promotion,
    },
  });
});

// GET /api/v1/subscription
// Returns the authenticated organization's subscription history only.
export const listMySubscriptions = asyncHandler(async (req, res) => {
  if (!req.user.organizationId) {
    throw new ApiError(403, "An organization account is required to view subscriptions.");
  }

  const subscriptions = await OrganizationSubscription.find({
    organizationId: req.user.organizationId,
  })
    .populate("planId", "name code description limits features")
    .sort({ createdAt: -1 })
    .lean();

  res.json({
    success: true,
    data: {
      subscriptions: subscriptions.map((subscription) => ({
        id: subscription._id,
        status: subscription.status,
        plan: subscription.planId
          ? {
              id: subscription.planId._id,
              name: subscription.planId.name,
              code: subscription.planId.code,
              description: subscription.planId.description,
            }
          : null,
        billing: {
          currency: subscription.currency,
          basePrice: subscription.basePrice,
          effectivePrice: subscription.effectivePrice,
          billingCycle: subscription.billingCycle,
          autoRenew: subscription.autoRenew,
          subscriptionStartAt: subscription.subscriptionStartAt,
          subscriptionEndAt: subscription.subscriptionEndAt,
          nextRenewalDate: subscription.nextBillingDate,
          trialStartAt: subscription.trialStartAt,
          trialEndAt: subscription.trialEndAt,
        },
        createdAt: subscription.createdAt,
        updatedAt: subscription.updatedAt,
      })),
    },
  });
});

// GET /api/v1/subscription/plans
// Lists plans that Internal Admin has made available to customer organizations.
export const listAvailablePlans = asyncHandler(async (req, res) => {
  if (!req.user.organizationId) {
    throw new ApiError(403, "An organization account is required to view subscription plans.");
  }

  const [plans, effectiveSubscription] = await Promise.all([
    SubscriptionPlan.find({ status: "active", isPublic: true })
      .select("name code description pricing currency limits features sortOrder")
      .sort({ sortOrder: 1, createdAt: 1 })
      .lean(),
    getEffectiveSubscription(req.user.organizationId),
  ]);

  res.json({
    success: true,
    data: {
      plans: plans.map((plan) => ({
        id: plan._id,
        name: plan.name,
        code: plan.code,
        description: plan.description,
        pricing: plan.pricing,
        currency: plan.currency,
        limits: {
          users: plan.limits.maxEmployees,
          employees: plan.limits.maxEmployees,
          storageGB: plan.limits.storageGB,
          socialAccounts: plan.limits.socialAccounts,
        },
        features: plan.features,
        isCurrentPlan: String(plan._id) === String(effectiveSubscription.plan?.id || ""),
      })),
    },
  });
});
