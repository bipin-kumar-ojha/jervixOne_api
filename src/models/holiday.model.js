import mongoose from "mongoose";

export const HOLIDAY_TYPES = ["company", "optional", "regional"];
export const HOLIDAY_APPLICABILITY = ["all", "locations"];
export const HOLIDAY_STATUSES = ["active", "inactive"];

const holidaySchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  date: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  type: { type: String, required: true, enum: HOLIDAY_TYPES },
  appliesTo: { type: String, required: true, enum: HOLIDAY_APPLICABILITY },
  locationIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "Location" }],
  applicabilityKey: { type: String, required: true, select: false },
  isPaid: { type: Boolean, default: true },
  description: { type: String, trim: true, maxlength: 500, default: "" },
  color: { type: String, trim: true, match: /^#[0-9A-Fa-f]{6}$/, default: "" },
  status: { type: String, enum: HOLIDAY_STATUSES, default: "active" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true, optimisticConcurrency: true });

holidaySchema.index({ organizationId: 1, date: 1, status: 1 });
holidaySchema.index({ organizationId: 1, type: 1, date: 1 });
holidaySchema.index({ organizationId: 1, locationIds: 1, date: 1 });
holidaySchema.index({ organizationId: 1, deletedAt: 1, date: 1 });
holidaySchema.index(
  { organizationId: 1, date: 1, type: 1, applicabilityKey: 1 },
  { unique: true, partialFilterExpression: { deletedAt: null } },
);

export const Holiday = mongoose.model("Holiday", holidaySchema);
