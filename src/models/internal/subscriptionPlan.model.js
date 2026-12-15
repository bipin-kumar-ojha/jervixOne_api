import mongoose from "mongoose";
const schema = new mongoose.Schema({
  name: { type: String, required: true, trim: true }, code: { type: String, required: true, unique: true, uppercase: true, trim: true }, description: { type: String, default: "", trim: true },
  pricing: { monthly: { type: Number, required: true, min: 0 }, yearly: { type: Number, min: 0, default: null } }, currency: { type: String, enum: ["INR"], default: "INR" },
  limits: { maxEmployees: { type: Number, required: true, min: 0 }, storageGB: { type: Number, default: 0, min: 0 }, socialAccounts: { type: Number, default: 0, min: 0 } },
  features: { type: [String], default: [] }, status: { type: String, enum: ["active", "inactive"], default: "active" }, isPublic: { type: Boolean, default: true }, sortOrder: { type: Number, default: 0 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin" }, updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin" },
}, { timestamps: true });
export const SubscriptionPlan = mongoose.model("SubscriptionPlan", schema);
