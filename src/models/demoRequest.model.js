import mongoose from "mongoose";

export const DEMO_REQUEST_STATUSES = [
  "pending",
  "in_progress",
  "preview_live",
  "converted",
  "closed",
];

const demoRequestSchema = new mongoose.Schema(
  {
    founderName: {
      type: String,
      required: true,
      trim: true,
    },

    companyName: {
      type: String,
      required: true,
      trim: true,
    },

    businessInfo: {
      type: String,
      required: true,
      trim: true,
    },

    whatsapp: {
      type: String,
      required: true,
      trim: true,
    },

    source: {
      type: String,
      trim: true,
      default: "home_page",
      index: true,
    },

    utmSource: {
      type: String,
      trim: true,
      default: "",
    },

    utmMedium: {
      type: String,
      trim: true,
      default: "",
    },

    utmCampaign: {
      type: String,
      trim: true,
      default: "",
    },

    status: {
      type: String,
      enum: DEMO_REQUEST_STATUSES,
      default: "pending",
      index: true,
    },
  },
  {
    timestamps: true,
  },
);

demoRequestSchema.index({ createdAt: -1 });
demoRequestSchema.index({ source: 1, status: 1, createdAt: -1 });

export const DemoRequest = mongoose.model("DemoRequest", demoRequestSchema);
export default DemoRequest;
