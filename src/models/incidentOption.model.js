import mongoose from "mongoose";
import { SUPPORT_PRIORITIES } from "./supportTicket.model.js";

const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 500, default: "" },
  code: { type: String, required: true, trim: true, lowercase: true, match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/ },
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", default: null },
  departmentName: { type: String, default: "" },
  defaultAssigneeId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  defaultPriority: { type: String, enum: SUPPORT_PRIORITIES, default: "medium" },
  slaMinutes: { type: Number, required: true, min: 1 },
  icon: { type: String, trim: true, maxlength: 100, default: "" },
  color: { type: String, trim: true, match: /^#[0-9A-Fa-f]{6}$/, default: "#3B66ED" },
  isActive: { type: Boolean, default: true },
  employeeVisible: { type: Boolean, default: true },
  displayOrder: { type: Number, default: 0, min: 0 },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true, optimisticConcurrency: true });
schema.index({ organizationId: 1, code: 1 }, { unique: true, partialFilterExpression: { deletedAt: null } });
schema.index({ organizationId: 1, isActive: 1, displayOrder: 1 });
schema.index({ organizationId: 1, departmentId: 1 });
export const IncidentOption = mongoose.model("IncidentOption", schema);
