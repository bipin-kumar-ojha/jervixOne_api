import Organization from "../../models/organization.model.js";
import { OrganizationSubscription } from "../../models/internal/organizationSubscription.model.js";
import { SubscriptionPlan } from "../../models/internal/subscriptionPlan.model.js";
import { ApiError } from "../../utils/ApiError.js";

export const FREE_PLAN_CODE = "FREE";

/**
 * Gives an organization its initial Free subscription. Calling it repeatedly is safe.
 */
export const provisionFreeSubscription = async (organizationId) => {
  const organization = await Organization.findById(organizationId).select("currentSubscriptionId");
  if (!organization) throw new ApiError(404, "Organization not found");

  if (organization.currentSubscriptionId) {
    const currentSubscription = await OrganizationSubscription.findById(organization.currentSubscriptionId);
    if (currentSubscription) return currentSubscription;
  }

  const existingSubscription = await OrganizationSubscription.findOne({ organizationId })
    .sort({ createdAt: -1 });
  if (existingSubscription) {
    await Organization.findByIdAndUpdate(organizationId, {
      currentSubscriptionId: existingSubscription._id,
      platformStatus: existingSubscription.status,
    });
    return existingSubscription;
  }

  const freePlan = await SubscriptionPlan.findOne({
    code: FREE_PLAN_CODE,
    status: "active",
  });
  if (!freePlan) {
    throw new ApiError(500, "The active FREE subscription plan is not configured.");
  }

  const subscription = await OrganizationSubscription.create({
    organizationId,
    planId: freePlan._id,
    status: "active",
    billingCycle: "monthly",
    basePrice: freePlan.pricing.monthly,
    effectivePrice: freePlan.pricing.monthly,
    currency: freePlan.currency,
    subscriptionStartAt: new Date(),
    autoRenew: false,
  });

  await Organization.findByIdAndUpdate(organizationId, {
    currentSubscriptionId: subscription._id,
    platformStatus: "active",
    plan: "free",
  });

  return subscription;
};
