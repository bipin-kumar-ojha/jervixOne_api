import mongoose from "mongoose";

const moduleCategorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, "Category name is required"],
      trim: true,
      minlength: [2, "Category name must be at least 2 characters"],
      maxlength: [100, "Category name must not exceed 100 characters"],
    },
    categoryKey: {
      type: String,
      required: [true, "Category key is required"],
      unique: true,
      uppercase: true,
      trim: true,
      match: [/^[A-Z0-9_]+$/, "Category key must contain only uppercase letters, numbers, and underscores"],
      minlength: [2, "Category key must be at least 2 characters"],
      maxlength: [50, "Category key must not exceed 50 characters"],
    },
    description: {
      type: String,
      trim: true,
      maxlength: [500, "Description must not exceed 500 characters"],
      default: "",
    },
    icon: {
      type: String,
      trim: true,
      default: "folder",
    },
    placement: {
      type: String,
      enum: ["sidebar", "workspace", "settings", "all"],
      default: "sidebar",
      index: true,
    },
    displayOrder: {
      type: Number,
      default: 0,
      min: [0, "Display order must be a non-negative number"],
      index: true,
    },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
      index: true,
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
moduleCategorySchema.index({ categoryKey: 1 }, { unique: true });
moduleCategorySchema.index({ placement: 1, displayOrder: 1 });
moduleCategorySchema.index({ status: 1, displayOrder: 1 });

export const ModuleCategory = mongoose.model("ModuleCategory", moduleCategorySchema);
export default ModuleCategory;
