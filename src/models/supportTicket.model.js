import mongoose from "mongoose";

export const SUPPORT_PRIORITIES = ["low", "medium", "high", "critical"];
export const SUPPORT_STATUSES = ["open", "assigned", "in_progress", "waiting_on_requester", "waiting_on_support", "resolved", "closed", "reopened", "cancelled"];
export const SUPPORT_TRANSITIONS = {
  open: ["assigned", "in_progress", "cancelled"],
  assigned: ["in_progress", "waiting_on_requester", "resolved", "cancelled"],
  in_progress: ["waiting_on_requester", "waiting_on_support", "resolved", "cancelled"],
  waiting_on_requester: ["in_progress", "resolved", "cancelled"],
  waiting_on_support: ["in_progress", "resolved", "cancelled"],
  resolved: ["closed", "reopened"],
  reopened: ["assigned", "in_progress", "resolved"],
  closed: ["reopened"],
  cancelled: ["reopened"],
};

const snapshot = (fields) => new mongoose.Schema(fields, { _id: false });
const ticketSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  ticketNumber: { type: String, required: true, trim: true },
  incidentOptionId: { type: mongoose.Schema.Types.ObjectId, ref: "IncidentOption", required: true },
  incidentSnapshot: snapshot({
    name: String, description: String, departmentId: mongoose.Schema.Types.ObjectId,
    departmentName: String, defaultPriority: { type: String, enum: SUPPORT_PRIORITIES }, slaMinutes: Number,
    icon: String, color: String,
  }),
  subject: { type: String, required: true, trim: true, minlength: 3, maxlength: 150 },
  description: { type: String, required: true, trim: true, minlength: 5, maxlength: 5000 },
  priority: { type: String, enum: SUPPORT_PRIORITIES, required: true },
  status: { type: String, enum: SUPPORT_STATUSES, required: true },
  raisedById: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  raisedBySnapshot: snapshot({ name: String, email: String, employeeCode: String }),
  assignedToId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  assignedToSnapshot: snapshot({ name: String, email: String }),
  departmentId: { type: mongoose.Schema.Types.ObjectId, ref: "Department", default: null },
  locationId: { type: mongoose.Schema.Types.ObjectId, ref: "Location", default: null },
  locationSnapshot: snapshot({ name: String, city: String }),
  device: { type: String, trim: true, maxlength: 200, default: "" },
  watchers: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
  attachmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "SupportTicketAttachment" }],
  slaMinutes: { type: Number, required: true, min: 1 },
  slaStartedAt: { type: Date, required: true },
  dueAt: { type: Date, required: true },
  firstResponseAt: { type: Date, default: null },
  resolvedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  cancelledAt: { type: Date, default: null },
  resolutionMinutes: { type: Number, default: null },
  isSlaBreached: { type: Boolean, default: false },
  slaBreachedAt: { type: Date, default: null },
  slaOverride: snapshot({ isOverridden: Boolean, previousDueAt: Date, newDueAt: Date, reason: String, changedById: mongoose.Schema.Types.ObjectId, changedAt: Date }),
  resolutionSummary: { type: String, trim: true, maxlength: 2000, default: "" },
  lastActivityAt: { type: Date, required: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true, optimisticConcurrency: true });

ticketSchema.index({ organizationId: 1, ticketNumber: 1 }, { unique: true });
ticketSchema.index({ organizationId: 1, status: 1, createdAt: -1 });
ticketSchema.index({ organizationId: 1, raisedById: 1, createdAt: -1 });
ticketSchema.index({ organizationId: 1, assignedToId: 1, status: 1 });
ticketSchema.index({ organizationId: 1, incidentOptionId: 1, status: 1 });
ticketSchema.index({ organizationId: 1, dueAt: 1, status: 1 });
ticketSchema.index({ organizationId: 1, priority: 1, createdAt: -1 });
ticketSchema.index({ organizationId: 1, lastActivityAt: -1 });
ticketSchema.index({ ticketNumber: "text", subject: "text", description: "text", "raisedBySnapshot.name": "text", "assignedToSnapshot.name": "text" });

export const SupportTicket = mongoose.model("SupportTicket", ticketSchema);
