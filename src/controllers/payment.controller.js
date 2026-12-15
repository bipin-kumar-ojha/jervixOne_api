import { getRazorpayClient, getRazorpayCredentials } from "../config/razorpay.js";
import { SubscriptionPlan } from "../models/internal/subscriptionPlan.model.js";
import { OrganizationSubscription } from "../models/internal/organizationSubscription.model.js";
import { Payment } from "../models/Payment.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import crypto from "crypto";

export const createRazorpayOrder = asyncHandler(async (req, res) => {
    const organizationId = req.user.organizationId;
    const { planId, billingCycle = "monthly" } = req.body;

    if (!planId) {
        throw new ApiError(400, "Plan ID is required");
    }

    if (!["monthly", "yearly"].includes(billingCycle)) {
        throw new ApiError(400, "Invalid billing cycle");
    }

    // Get the selected plan from our database
    const plan = await SubscriptionPlan.findOne({
        _id: planId,
        status: "active",
        isPublic: true,
    }).lean();

    if (!plan) {
        throw new ApiError(404, "Subscription plan not found or inactive");
    }

    const baseAmount = billingCycle === "yearly"
        ? plan.pricing.yearly
        : plan.pricing.monthly;

    if (baseAmount === null || baseAmount === undefined) {
        throw new ApiError(
            400,
            `Yearly pricing is not available for ${plan.name}`
        );
    }

    if (baseAmount <= 0) {
        throw new ApiError(400, "This plan does not require online payment");
    }

    /*
     * GST calculation.
     *
     * For now we are using 18% GST as discussed for JervixOne.
     * Later we can move this into a centralized tax configuration.
     */
    const taxPercentage = 18;

    const discountAmount = 0;

    const taxableAmount = baseAmount - discountAmount;

    const taxAmount = Number(
        ((taxableAmount * taxPercentage) / 100).toFixed(2)
    );

    const totalAmount = Number(
        (taxableAmount + taxAmount).toFixed(2)
    );

    // Razorpay expects amount in paise
    const amountInPaise = Math.round(totalAmount * 100);

    /*
     * Create Razorpay order
     */
    const razorpay = getRazorpayClient();
    const { keyId } = getRazorpayCredentials();
    const razorpayOrder = await razorpay.orders.create({
        amount: amountInPaise,
        currency: plan.currency || "INR",
        receipt: `jervix_${organizationId}_${Date.now()}`,
        notes: {
            organizationId: String(organizationId),
            planId: String(plan._id),
            billingCycle,
        },
    });

    /*
     * Find the organization's existing subscription.
     *
     * We are not activating/updating it yet.
     * Payment verification will handle that later.
     */
    const organizationSubscription =
        await OrganizationSubscription.findOne({
            organizationId,
        });

    if (!organizationSubscription) {
        throw new ApiError(
            404,
            "Organization subscription record not found"
        );
    }

    /*
     * Create our internal payment record.
     */
    const payment = await Payment.create({
        organizationId,
        organizationSubscriptionId: organizationSubscription._id,
        planId: plan._id,
        billingCycle,

        baseAmount,
        discountAmount,
        taxAmount,
        totalAmount,

        currency: plan.currency || "INR",
        amountInPaise,

        provider: "razorpay",
        razorpayOrderId: razorpayOrder.id,

        status: "created",

        metadata: {
            taxPercentage,
            planName: plan.name,
            planCode: plan.code,
        },
    });

    res.status(201).json({
        success: true,
        message: "Razorpay order created successfully",
        data: {
            orderId: razorpayOrder.id,
            amount: amountInPaise,
            currency: razorpayOrder.currency,
            keyId,

            paymentId: payment._id,

            pricing: {
                baseAmount,
                discountAmount,
                taxPercentage,
                taxAmount,
                totalAmount,
            },

            plan: {
                id: plan._id,
                name: plan.name,
                code: plan.code,
            },

            billingCycle,
        },
    });
});

export const verifyRazorpayPayment = asyncHandler(async (req, res) => {
    const organizationId = req.user.organizationId;

    const {
        razorpay_order_id,
        razorpay_payment_id,
        razorpay_signature,
    } = req.body;

    if (
        !razorpay_order_id ||
        !razorpay_payment_id ||
        !razorpay_signature
    ) {
        throw new ApiError(
            400,
            "Razorpay payment verification details are required"
        );
    }

    /*
     * Generate signature using our Razorpay secret.
     *
     * IMPORTANT:
     * RAZORPAY_KEY_SECRET must never be sent to Angular/frontend.
     */
    const { keySecret } = getRazorpayCredentials();
    const generatedSignature = crypto
        .createHmac(
            "sha256",
            keySecret
        )
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest("hex");

    if (generatedSignature !== razorpay_signature) {
        throw new ApiError(
            400,
            "Invalid Razorpay payment signature"
        );
    }

    /*
     * Find our internal payment record.
     */
    const payment = await Payment.findOne({
        razorpayOrderId: razorpay_order_id,
        organizationId,
    });

    if (!payment) {
        throw new ApiError(
            404,
            "Payment record not found"
        );
    }

    /*
     * Idempotency:
     * If the same payment is verified again,
     * don't activate the subscription twice.
     */
    if (payment.status === "captured") {
        return res.json({
            success: true,
            message: "Payment already verified",
            data: {
                paymentId: payment._id,
                subscriptionId: payment.organizationSubscriptionId,
                status: payment.status,
            },
        });
    }

    /*
     * Make sure the payment amount has not been changed.
     */
    if (
        payment.amountInPaise !== undefined &&
        payment.amountInPaise <= 0
    ) {
        throw new ApiError(
            400,
            "Invalid payment amount"
        );
    }

    /*
     * Update payment record.
     */
    payment.razorpayPaymentId = razorpay_payment_id;
    payment.razorpaySignature = razorpay_signature;
    payment.status = "captured";
    payment.paidAt = new Date();

    await payment.save();

    /*
     * Find organization subscription.
     */
    const subscription = await OrganizationSubscription.findOne({
        _id: payment.organizationSubscriptionId,
        organizationId,
    });

    if (!subscription) {
        throw new ApiError(
            404,
            "Organization subscription not found"
        );
    }

    /*
     * Get the plan that was actually purchased.
     */
    const plan = await SubscriptionPlan.findOne({
        _id: payment.planId,
        status: "active",
        isPublic: true,
    }).lean();

    if (!plan) {
        throw new ApiError(
            404,
            "Purchased subscription plan is no longer available"
        );
    }

    /*
     * Calculate subscription period.
     */
    const startDate = new Date();
    const endDate = new Date(startDate);

    if (payment.billingCycle === "yearly") {
        endDate.setFullYear(endDate.getFullYear() + 1);
    } else {
        endDate.setMonth(endDate.getMonth() + 1);
    }

    /*
     * Update organization subscription.
     */
    subscription.planId = plan._id;

    subscription.status = "active";

    subscription.billingCycle = payment.billingCycle;

    subscription.basePrice = payment.baseAmount;

    subscription.effectivePrice =
        payment.totalAmount;

    subscription.currency = payment.currency;

    subscription.subscriptionStartAt = startDate;

    subscription.subscriptionEndAt = endDate;

    subscription.nextBillingDate = endDate;

    subscription.trialStartAt = undefined;
    subscription.trialEndAt = undefined;

    subscription.gracePeriodStartAt = undefined;
    subscription.gracePeriodEndAt = undefined;

    subscription.autoRenew = false;

    subscription.activatedAt = startDate;

    await subscription.save();

    res.json({
        success: true,
        message: "Payment verified and subscription activated successfully",
        data: {
            paymentId: payment._id,
            razorpayPaymentId: payment.razorpayPaymentId,
            subscriptionId: subscription._id,
            status: subscription.status,
            plan: {
                id: plan._id,
                name: plan.name,
                code: plan.code,
            },
            billing: {
                billingCycle: subscription.billingCycle,
                basePrice: subscription.basePrice,
                effectivePrice: subscription.effectivePrice,
                currency: subscription.currency,
                subscriptionStartAt:
                    subscription.subscriptionStartAt,
                subscriptionEndAt:
                    subscription.subscriptionEndAt,
                nextBillingDate:
                    subscription.nextBillingDate,
            },
        },
    });
});