import mongoose from "mongoose";
const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  ticketId: { type: mongoose.Schema.Types.ObjectId, ref: "SupportTicket", required: true, index: true },
  commentId: { type: mongoose.Schema.Types.ObjectId, ref: "SupportTicketComment", default: null },
  originalName: { type: String, required: true },
  storageKey: { type: String, required: true },
  url: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, required: true },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
}, { timestamps: true });
schema.index({ organizationId: 1, ticketId: 1, deletedAt: 1 });
export const SupportTicketAttachment = mongoose.model("SupportTicketAttachment", schema);
