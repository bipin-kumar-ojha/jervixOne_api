import mongoose from "mongoose";

const organizationSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: 2,
    maxlength: 150,
  },
  displayName: { type: String, trim: true, maxlength: 100, default: "" },
  legalName: { type: String, trim: true, maxlength: 200, default: "" },

  orgCode: {
    type: String,
    unique: true,
  },
  industry: { type: String, trim: true, maxlength: 100, default: "" },
  companySize: { type: String, enum: ["", "1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5000+"], default: "" },
  foundedYear: { type: Number, min: 1800, max: new Date().getUTCFullYear(), default: null },
  description: { type: String, trim: true, maxlength: 2000, default: "" },
  businessEmail: { type: String, trim: true, lowercase: true, default: "" },
  phone: { type: String, trim: true, maxlength: 30, default: "" },
  website: { type: String, trim: true, default: "" },
  linkedIn: { type: String, trim: true, default: "" },
  registrationNumber: { type: String, trim: true, maxlength: 100, default: "" },
  gstNumber: { type: String, trim: true, uppercase: true, default: "" },
  panNumber: { type: String, trim: true, uppercase: true, default: "" },
  legalStructure: { type: String, trim: true, maxlength: 100, default: "" },
  logoUrl: { type: String, default: "" },
  logoStorageKey: { type: String, default: "", select: false },
  coverImageUrl: { type: String, default: "" },
  coverImageStorageKey: { type: String, default: "", select: false },
  primaryColor: { type: String, match: /^#[0-9A-Fa-f]{6}$/, default: "#2457F5" },
  darkColor: { type: String, match: /^#[0-9A-Fa-f]{6}$/, default: "#14213D" },
  lightColor: { type: String, match: /^#[0-9A-Fa-f]{6}$/, default: "#F5F7FF" },
  isVerified: { type: Boolean, default: false },
  headOfficeLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "Location", default: null },
  updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },

  // The admin user who owns this org
  ownerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    default: null, // Set after user is created
  },

  plan: {
    type: String,
    enum: ["free", "pro", "enterprise"],
    default: "free",
  },

  subscriptionKey: {
    type: String,
    default: "Free Trial",
    trim: true,
  },

  subscriptionStatus: {
    type: String,
    enum: ["active", "inactive", "expired"],
    default: "inactive", // ← starts inactive until activated
  },

  // Activation code tied to this specific org
  activationCode: {
    type: String,
    default: null,
  },

  activationCodeUsed: {
    type: Boolean,
    default: false,
  },

  expiresAt: {
    type: Date,
    default: null,
  },
  subscriptionExpiresAt: { type: Date, default: null },
  platformStatus: { type: String, enum: ["pending", "trial", "active", "past_due", "expired", "suspended", "cancelled"], default: "pending", index: true },
  currentSubscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: "OrganizationSubscription", default: null },
  activatedAt: { type: Date, default: null },
  activatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin", default: null },
  suspendedAt: { type: Date, default: null },
  suspendedBy: { type: mongoose.Schema.Types.ObjectId, ref: "InternalAdmin", default: null },
  suspensionReason: { type: String, trim: true, maxlength: 500, default: null },

}, { timestamps: true });

export default mongoose.model("Organization", organizationSchema);
