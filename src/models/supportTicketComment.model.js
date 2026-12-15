import mongoose from "mongoose";
const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  ticketId: { type: mongoose.Schema.Types.ObjectId, ref: "SupportTicket", required: true, index: true },
  authorId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  authorSnapshot: { name: String, email: String },
  type: { type: String, enum: ["public_comment", "internal_note"], required: true },
  body: { type: String, required: true, trim: true, minlength: 1, maxlength: 5000 },
  attachmentIds: [{ type: mongoose.Schema.Types.ObjectId, ref: "SupportTicketAttachment" }],
  isEdited: { type: Boolean, default: false },
  editedAt: { type: Date, default: null },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
}, { timestamps: true });
schema.index({ organizationId: 1, ticketId: 1, createdAt: -1 });
export const SupportTicketComment = mongoose.model("SupportTicketComment", schema);
