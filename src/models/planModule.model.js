import mongoose from "mongoose";

const planModuleSchema = new mongoose.Schema(
  {
    planId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "SubscriptionPlan",
      required: [true, "Plan ID is required"],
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
      default: true,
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
planModuleSchema.index({ planId: 1, moduleId: 1 }, { unique: true });
planModuleSchema.index({ planId: 1, enabled: 1 });
planModuleSchema.index({ moduleId: 1 });

export const PlanModule = mongoose.model("PlanModule", planModuleSchema);
export default PlanModule;
