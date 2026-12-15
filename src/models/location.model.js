import mongoose from "mongoose";

const locationSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  code: { type: String, required() { return this.isNew; }, trim: true, uppercase: true, maxlength: 30, match: /^[A-Za-z0-9]+(?:-[A-Za-z0-9]+)*$/ },
  addressLine1: { type: String, required() { return this.isNew; }, trim: true, maxlength: 200 },
  addressLine2: { type: String, trim: true, maxlength: 200, default: "" },
  city: { type: String, required() { return this.isNew; }, trim: true, maxlength: 100 },
  state: { type: String, required() { return this.isNew; }, trim: true, maxlength: 100 },
  postalCode: { type: String, required() { return this.isNew; }, trim: true, maxlength: 20 },
  country: { type: String, required() { return this.isNew; }, trim: true, maxlength: 100 },
  phone: { type: String, trim: true, maxlength: 30, default: "" },
  email: { type: String, trim: true, lowercase: true, default: "" },
  timezone: { type: String, required() { return this.isNew; }, default: "UTC" },
  latitude: { type: Number, min: -90, max: 90, default: null },
  longitude: { type: Number, min: -180, max: 180, default: null },
  isHeadOffice: { type: Boolean, default: false },
  status: { type: String, enum: ["active", "inactive"], default: "active" },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  deletedAt: { type: Date, default: null },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
}, { timestamps: true });

locationSchema.index({ organizationId: 1, status: 1, name: 1 });
locationSchema.index({ organizationId: 1, code: 1 }, { unique: true, partialFilterExpression: { deletedAt: null, code: { $type: "string" } } });
locationSchema.index({ organizationId: 1, isHeadOffice: 1 });

export const Location = mongoose.model("Location", locationSchema);
