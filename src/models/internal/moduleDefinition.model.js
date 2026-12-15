import mongoose from "mongoose";

const moduleDefinitionSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, lowercase: true, trim: true, match: /^[a-z][a-z0-9_]*$/ },
  name: { type: String, required: true, trim: true, maxlength: 100 },
  description: { type: String, trim: true, maxlength: 500, default: "" },
  routes: { type: Array, default: [] },
  defaultEnabled: { type: Boolean, default: true },
  status: { type: String, enum: ["active", "inactive"], default: "active" },
  placement: { type: String, enum: ["sidebar", "workspace", "settings"], default: "sidebar" },
  dependencies: { type: [String], default: [] },
  displayOrder: { type: Number, default: 0 },
}, { timestamps: true });


moduleDefinitionSchema.index({ status: 1, displayOrder: 1 });

export const ModuleDefinition = mongoose.model("ModuleDefinition", moduleDefinitionSchema);
