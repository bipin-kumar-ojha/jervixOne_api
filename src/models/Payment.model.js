import mongoose from "mongoose";

const schema = new mongoose.Schema({

    organizationId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Organization",
        required: true
    },

    organizationSubscriptionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "OrganizationSubscription",
        required: true
    },

    planId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "SubscriptionPlan",
        required: true
    },

    billingCycle: {
        type: String,
        enum: ["monthly", "yearly"],
        required: true
    },

    // Pricing snapshot at the time of payment
    baseAmount: {
        type: Number,
        required: true,
        min: 0
    },

    discountAmount: {
        type: Number,
        default: 0,
        min: 0
    },

    taxAmount: {
        type: Number,
        default: 0,
        min: 0
    },

    totalAmount: {
        type: Number,
        required: true,
        min: 0
    },

    currency: {
        type: String,
        enum: ["INR"],
        default: "INR"
    },

    // Razorpay uses the smallest currency unit.
    amountInPaise: {
        type: Number,
        required: true,
        min: 0
    },

    provider: {
        type: String,
        enum: ["razorpay"],
        default: "razorpay"
    },

    razorpayOrderId: {
        type: String,
        unique: true,
        sparse: true,
        index: true
    },

    razorpayPaymentId: {
        type: String,
        unique: true,
        sparse: true,
        index: true
    },

    razorpaySignature: {
        type: String,
        default: null
    },

    status: {
        type: String,
        enum: [
            "created",
            "attempted",
            "captured",
            "failed",
            "refunded",
            "partially_refunded"
        ],
        default: "created",
        required: true
    },

    paymentMethod: {
        type: String,
        default: null
    },

    failureReason: {
        type: String,
        default: null
    },

    paidAt: {
        type: Date,
        default: null
    },

    metadata: {
        type: mongoose.Schema.Types.Mixed,
        default: {}
    }

}, { timestamps: true });


schema.index({ organizationId: 1, createdAt: -1 });

schema.index({
    organizationSubscriptionId: 1,
    createdAt: -1
});


export const Payment = mongoose.model("Payment", schema);