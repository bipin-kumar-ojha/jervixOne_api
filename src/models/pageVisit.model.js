import mongoose from "mongoose";

const pageVisitSchema = new mongoose.Schema(
  {
    path: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },

    pageTitle: {
      type: String,
      trim: true,
      default: "",
    },

    host: {
      type: String,
      trim: true,
      lowercase: true,
      default: "",
      index: true,
    },

    visitorId: {
      type: String,
      required: true,
      trim: true,
      index: true,
    },

    sessionId: {
      type: String,
      trim: true,
      default: "",
    },

    isRepeat: {
      type: Boolean,
      default: false,
    },

    isPageRepeat: {
      type: Boolean,
      default: false,
    },

    visitNumber: {
      type: Number,
      default: 1,
    },

    pageVisitNumber: {
      type: Number,
      default: 1,
    },

    browser: {
      type: String,
      trim: true,
      default: "",
    },

    os: {
      type: String,
      trim: true,
      default: "",
    },

    osVersion: {
      type: String,
      trim: true,
      default: "",
    },

    deviceType: {
      type: String,
      trim: true,
      default: "",
    },

    deviceModel: {
      type: String,
      trim: true,
      default: "",
    },

    architecture: {
      type: String,
      trim: true,
      default: "",
    },

    cpuCores: {
      type: Number,
      default: null,
    },

    memoryGb: {
      type: Number,
      default: null,
    },

    systemName: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    browserLabel: {
      type: String,
      trim: true,
      default: "",
    },

    userAgent: {
      type: String,
      trim: true,
      default: "",
    },

    ipAddress: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    ip: {
      type: String,
      trim: true,
      default: "",
    },

    isp: {
      type: String,
      trim: true,
      default: "",
    },

    city: {
      type: String,
      trim: true,
      default: "",
      index: true,
    },

    region: {
      type: String,
      trim: true,
      default: "",
    },

    country: {
      type: String,
      trim: true,
      default: "",
    },

    postalCode: {
      type: String,
      trim: true,
      default: "",
    },

    latitude: {
      type: Number,
      default: null,
    },

    longitude: {
      type: Number,
      default: null,
    },

    locationSource: {
      type: String,
      trim: true,
      default: "",
    },

    locationLabel: {
      type: String,
      trim: true,
      default: "",
    },

    timezone: {
      type: String,
      trim: true,
      default: "",
    },

    language: {
      type: String,
      trim: true,
      default: "",
    },

    referrer: {
      type: String,
      trim: true,
      default: "",
    },

    screen: {
      type: String,
      trim: true,
      default: "",
    },

    visitedAt: {
      type: Date,
      default: Date.now,
      index: true,
    },

    isBot: {
      type: Boolean,
      default: false,
      index: true,
    },

    botReason: {
      type: String,
      trim: true,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

pageVisitSchema.index({ path: 1, visitedAt: -1 });
pageVisitSchema.index({ path: 1, visitorId: 1 });
pageVisitSchema.index({ locationLabel: 1, visitedAt: -1 });
pageVisitSchema.index({ host: 1, visitedAt: -1 });
pageVisitSchema.index({ systemName: 1, visitedAt: -1 });
pageVisitSchema.index({ isBot: 1, visitedAt: -1 });

export const PageVisit = mongoose.model("PageVisit", pageVisitSchema);
export default PageVisit;
