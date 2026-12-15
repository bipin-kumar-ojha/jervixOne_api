import mongoose from "mongoose";

const organizationModuleAccessSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  moduleKey: { type: String, required: true, lowercase: true, trim: true },
  enabled: { type: Boolean, required: true },
  source: { type: String, enum: ["manual_override", "trial"], default: "manual_override" },
  reason: { type: String, trim: true, maxlength: 500, default: "" },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin", required: true },
  enabledAt: { type: Date, default: null },
  disabledAt: { type: Date, default: null },
}, { timestamps: true });

organizationModuleAccessSchema.index({ organizationId: 1, moduleKey: 1 }, { unique: true });
organizationModuleAccessSchema.index({ organizationId: 1, enabled: 1 });

export const OrganizationModuleAccess = mongoose.model("OrganizationModuleAccess", organizationModuleAccessSchema);
