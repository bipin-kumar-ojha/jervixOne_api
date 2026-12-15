import mongoose from "mongoose";
const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  sequence: { type: Number, default: 1000 },
}, { timestamps: true });
export const SupportTicketCounter = mongoose.model("SupportTicketCounter", schema);
