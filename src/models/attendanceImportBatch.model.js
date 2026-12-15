import mongoose from "mongoose";

const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  fileName: { type: String, required: true, trim: true }, uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, uploadedAt: { type: Date, default: Date.now },
  totalRows: { type: Number, default: 0 }, validRows: { type: Number, default: 0 }, invalidRows: { type: Number, default: 0 }, duplicateRows: { type: Number, default: 0 }, conflictRows: { type: Number, default: 0 }, importedRows: { type: Number, default: 0 },
  status: { type: String, enum: ["previewed", "processing", "completed", "completed_with_errors", "failed"], default: "previewed" }, errorSummary: { type: [Object], default: [] }, conflictAction: { type: String, enum: ["skip", "replace"], default: "skip" },
}, { timestamps: true });
schema.index({ organizationId: 1, uploadedAt: -1 });
export const AttendanceImportBatch = mongoose.model("AttendanceImportBatch", schema);
