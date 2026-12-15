import { OrganizationSubscription } from "../../models/internal/organizationSubscription.model.js";
import { PromoRedemption } from "../../models/internal/promoRedemption.model.js";
import Organization from "../../models/organization.model.js";
import { ApiError } from "../../utils/ApiError.js";

export const getEffectiveSubscription = async (organizationId) => {
  const organization = await Organization.findById(organizationId).select("platformStatus currentSubscriptionId").lean();
  if (!organization) throw new ApiError(404, "Organization not found");
  const query = organization.currentSubscriptionId ? { _id: organization.currentSubscriptionId } : { organizationId, status: { $in: ["trial", "active", "past_due", "suspended", "expired"] } };
  const subscription = await OrganizationSubscription.findOne(query).populate("planId").lean();
  if (!subscription) return { organizationStatus: organization.platformStatus, subscriptionStatus: null };
  const plan = subscription.planId;
  const enabled = new Set([...(plan.features || []), ...(subscription.overrides?.enabledFeatures || [])]);
  for (const feature of subscription.overrides?.disabledFeatures || []) enabled.delete(feature);
  const limit = (key) => subscription.overrides?.[key] ?? plan.limits?.[key] ?? 0;
  const redemption = subscription.currentPromoRedemptionId ? await PromoRedemption.findById(subscription.currentPromoRedemptionId).lean() : null;
  return { organizationStatus: organization.platformStatus, subscriptionStatus: subscription.status, subscriptionId: subscription._id,
    plan: { id: plan._id, name: plan.name, code: plan.code, description: plan.description }, basePrice: subscription.basePrice, effectivePrice: subscription.effectivePrice, currency: subscription.currency,
    billingCycle: subscription.billingCycle, trialStartAt: subscription.trialStartAt, trialEndAt: subscription.trialEndAt, subscriptionStartAt: subscription.subscriptionStartAt, subscriptionEndAt: subscription.subscriptionEndAt, nextBillingDate: subscription.nextBillingDate, gracePeriodEndAt: subscription.gracePeriodEndAt, autoRenew: subscription.autoRenew,
    limits: { maxEmployees: limit("maxEmployees"), storageGB: limit("storageGB"), socialAccounts: limit("socialAccounts") }, features: [...enabled].sort(),
    promotion: redemption ? { code: redemption.promoCodeSnapshot.code, discountType: redemption.discountType, discountValue: redemption.discountValue, discountAmount: redemption.discountAmount, endsAt: redemption.endsAt, status: redemption.status } : null,
  };
};
