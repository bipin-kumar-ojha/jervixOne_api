import { PromoCode } from "../../models/internal/promoCode.model.js";
import { PromoRedemption } from "../../models/internal/promoRedemption.model.js";
import { ApiError } from "../../utils/ApiError.js";
const fail = (message, code = "PROMO_INVALID") => { throw new ApiError(422, message, true, code); };
export const validatePromo = async ({ organizationId, planId, promoCode, basePrice }) => {
  const promo = await PromoCode.findOne({ code: String(promoCode).trim().toUpperCase() });
  if (!promo || promo.status !== "active") fail("Promo code is invalid");
  const now = new Date();
  if (now < promo.validFrom || now > promo.validUntil) fail("Promo code has expired", "PROMO_EXPIRED");
  if (promo.applicablePlanIds.length && !promo.applicablePlanIds.some((id) => id.equals(planId))) fail("Promo code is not valid for this plan");
  if (promo.maxRedemptions && promo.redemptionCount >= promo.maxRedemptions) fail("Promo redemption limit reached", "PROMO_LIMIT_REACHED");
  const used = await PromoRedemption.countDocuments({ organizationId, promoCodeId: promo._id, status: { $ne: "cancelled" } });
  if (used >= promo.perOrganizationLimit) fail("Organization promo redemption limit reached", "PROMO_LIMIT_REACHED");
  const discountAmount = promo.discountType === "percentage" ? basePrice * promo.discountValue / 100 : Math.min(basePrice, promo.discountValue);
  return { promo, basePrice, discountAmount: Number(discountAmount.toFixed(2)), finalPrice: Number((basePrice - discountAmount).toFixed(2)) };
};
