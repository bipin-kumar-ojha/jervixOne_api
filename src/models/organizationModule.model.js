import mongoose from "mongoose";

const organizationModuleSchema = new mongoose.Schema(
  {
    organizationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Organization",
      required: [true, "Organization ID is required"],
      index: true,
    },
    moduleId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Module",
      required: [true, "Module ID is required"],
      index: true,
    },
    enabled: {
      type: Boolean,
      required: [true, "Enabled status is required"],
    },
    reason: {
      type: String,
      trim: true,
      maxlength: [500, "Reason must not exceed 500 characters"],
      default: "",
    },
    expiresAt: {
      type: Date,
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
organizationModuleSchema.index({ organizationId: 1, moduleId: 1 }, { unique: true });
organizationModuleSchema.index({ organizationId: 1, enabled: 1 });
organizationModuleSchema.index({ moduleId: 1 });

export const OrganizationModule = mongoose.model("OrganizationModule", organizationModuleSchema);
export default OrganizationModule;
