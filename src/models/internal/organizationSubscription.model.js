import mongoose from "mongoose";
const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true }, planId: { type: mongoose.Schema.Types.ObjectId, ref: "SubscriptionPlan", required: true },
  status: { type: String, enum: ["trial", "active", "past_due", "expired", "suspended", "cancelled"], required: true }, billingCycle: { type: String, enum: ["monthly", "yearly"], default: "monthly" },
  basePrice: { type: Number, required: true, min: 0 }, effectivePrice: { type: Number, required: true, min: 0 }, currency: { type: String, enum: ["INR"], default: "INR" },
  trialStartAt: Date, trialEndAt: Date, subscriptionStartAt: Date, subscriptionEndAt: Date, nextBillingDate: Date, gracePeriodStartAt: Date, gracePeriodEndAt: Date,
  currentPromoRedemptionId: { type: mongoose.Schema.Types.ObjectId, ref: "PromoRedemption", default: null },
  overrides: { maxEmployees: { type: Number, min: 0, default: null }, storageGB: { type: Number, min: 0, default: null }, socialAccounts: { type: Number, min: 0, default: null }, enabledFeatures: { type: [String], default: [] }, disabledFeatures: { type: [String], default: [] } },
  autoRenew: { type: Boolean, default: false }, createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin" }, updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin" }, activatedAt: Date, activatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin" }, suspendedAt: Date, suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin" }, suspensionReason: String, cancelledAt: Date, cancelledBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin" }, cancellationReason: String,
}, { timestamps: true });
schema.index({ organizationId: 1, status: 1 });
schema.index({ organizationId: 1 }, { unique: true, partialFilterExpression: { status: { $in: ["trial", "active", "past_due"] } } });
export const OrganizationSubscription = mongoose.model("OrganizationSubscription", schema);
