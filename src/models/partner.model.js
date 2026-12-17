import mongoose from "mongoose";

export const PARTNERSHIP_TYPES = [
  "White-Label Delivery Partner",
  "Referral Partner",
  "Strategic Tech Partner",
];

export const PARTNER_SERVICE_INTERESTS = [
  "AI Development",
  "Web Applications",
  "Mobile Applications",
  "SaaS Development",
  "Custom Software",
  "Cloud & Enterprise",
];

export const PARTNER_STATUSES = [
  "pending_review",
  "approved",
  "active",
];

export const PARTNER_SOURCES = [
  "public_partners_page",
  "admin_onboarding",
];

const partnerSchema = new mongoose.Schema(
  {
    companyName: {
      type: String,
      required: true,
      trim: true,
    },

    websiteUrl: {
      type: String,
      required: true,
      trim: true,
    },

    contactName: {
      type: String,
      required: true,
      trim: true,
    },

    role: {
      type: String,
      required: true,
      trim: true,
    },

    businessEmail: {
      type: String,
      required: true,
      lowercase: true,
      trim: true,
      index: true,
    },

    whatsapp: {
      type: String,
      required: true,
      trim: true,
    },

    partnershipType: {
      type: String,
      required: true,
      enum: PARTNERSHIP_TYPES,
      index: true,
    },

    serviceInterests: {
      type: [String],
      required: true,
      enum: PARTNER_SERVICE_INTERESTS,
      validate: {
        validator: (value) => Array.isArray(value) && value.length > 0,
        message: "At least one service interest is required",
      },
    },

    notes: {
      type: String,
      trim: true,
      default: "",
    },

    ndaAccepted: {
      type: Boolean,
      default: false,
    },

    status: {
      type: String,
      enum: PARTNER_STATUSES,
      default: "pending_review",
      index: true,
    },

    internalNotes: {
      type: String,
      trim: true,
      default: "",
    },

    commissionTerms: {
      type: String,
      trim: true,
      default: "",
    },

    source: {
      type: String,
      enum: PARTNER_SOURCES,
      default: "public_partners_page",
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

partnerSchema.index({ createdAt: -1 });
partnerSchema.index({ status: 1, partnershipType: 1, createdAt: -1 });

export const Partner = mongoose.model("Partner", partnerSchema);
export default Partner;
