import mongoose from "mongoose";

const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  url: { type: String, required: true },
  publicId: { type: String, required: true },
  mimeType: { type: String, required: true },
  size: { type: Number, required: true, min: 1 },
  originalName: { type: String, required: true, maxlength: 255 },
}, { timestamps: true });

schema.index({ organizationId: 1, createdAt: -1 });
export const LeaveAttachment = mongoose.model("LeaveAttachment", schema);
