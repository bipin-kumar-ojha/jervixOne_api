import mongoose from "mongoose";
const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  ticketId: { type: mongoose.Schema.Types.ObjectId, ref: "SupportTicket", required: true, index: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  actorSnapshot: { name: String, email: String },
  action: { type: String, required: true, enum: ["ticket_created","assigned","reassigned","status_changed","priority_changed","incident_changed","comment_added","internal_note_added","attachment_added","attachment_removed","sla_overridden","sla_breached","resolved","closed","reopened","cancelled","ticket_updated"] },
  message: { type: String, required: true, maxlength: 500 },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  visibility: { type: String, enum: ["public", "internal"], default: "public" },
}, { timestamps: { createdAt: true, updatedAt: false } });
schema.index({ organizationId: 1, ticketId: 1, createdAt: -1 });
export const SupportTicketActivity = mongoose.model("SupportTicketActivity", schema);
