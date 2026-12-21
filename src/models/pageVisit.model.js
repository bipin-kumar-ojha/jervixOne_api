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

    deviceType: {
      type: String,
      trim: true,
      default: "",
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

    ip: {
      type: String,
      trim: true,
      default: "",
    },

    city: {
      type: String,
      trim: true,
      default: "",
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
  },
  {
    timestamps: true,
  },
);

pageVisitSchema.index({ path: 1, visitedAt: -1 });
pageVisitSchema.index({ path: 1, visitorId: 1 });
pageVisitSchema.index({ locationLabel: 1, visitedAt: -1 });
pageVisitSchema.index({ host: 1, visitedAt: -1 });

export const PageVisit = mongoose.model("PageVisit", pageVisitSchema);
export default PageVisit;
