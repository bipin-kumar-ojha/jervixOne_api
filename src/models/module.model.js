import mongoose from "mongoose";

const moduleSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Module name is required"],
      trim: true,
      minlength: [2, "Module name must be at least 2 characters"],
      maxlength: [100, "Module name must not exceed 100 characters"],
    },
    moduleCode: {
      type: String,
      required: [true, "Module code is required"],
      unique: true,
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9_]+$/, "Module code must be uppercase letters, numbers, and underscores only"],
      minlength: [2, "Module code must be at least 2 characters"],
      maxlength: [50, "Module code must not exceed 50 characters"],
    },
    route: {
      type: String,
      required: [true, "Module route is required"],
      trim: true,
      maxlength: [200, "Route must not exceed 200 characters"],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [1000, "Description must not exceed 1000 characters"],
      default: "",
    },
    icon: {
      type: String,
      trim: true,
      default: "",
    },
    categoryId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "ModuleCategory",
      default: null,
      index: true,
    },
    category: {
      type: String,
      trim: true,
      default: "General",
    },

    placement: {
      type: String,
      enum: ["sidebar", "workspace", "settings"],
      default: "sidebar",
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ["active", "inactive", "coming_soon", "deprecated"],
      default: "active",
      index: true,
    },
    displayOrder: {
      type: Number,
      default: 0,
      min: [0, "Display order must be a non-negative number"],
      index: true,
    },
    isCore: {
      type: Boolean,
      default: false,
    },
    isPremium: {
      type: Boolean,
      default: false,
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      default: null,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InternalAdmin",
      default: null,
    },
    updatedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "InternalAdmin",
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

// Indexes
moduleSchema.index({ moduleCode: 1 }, { unique: true });
moduleSchema.index({ status: 1, displayOrder: 1 });
moduleSchema.index({ category: 1 });
moduleSchema.index({ placement: 1 });
moduleSchema.index({ categoryId: 1, displayOrder: 1 });

export const Module = mongoose.model("Module", moduleSchema);

export default Module;
