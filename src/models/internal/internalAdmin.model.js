import bcrypt from "bcrypt";
import mongoose from "mongoose";

const SALT_ROUNDS = 12;

const sessionSchema = new mongoose.Schema({
  token: { type: String, required: true, select: false },
  ip: { type: String, default: "" },
  userAgent: { type: String, default: "" },
  createdAt: { type: Date, default: Date.now },
}, { _id: true });

const internalAdminSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 150 },
  username: {
    type: String,
    required: true,
    unique: true,
    lowercase: true,
    trim: true,
    minlength: 3,
    maxlength: 50,
    match: /^[a-z0-9._-]+$/,
    index: true,
  },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true, index: true },
  password: { type: String, required: true, select: false },
  role: {
    type: String,
    enum: ["super_admin", "admin", "operations", "support", "finance"],
    default: "super_admin",
    required: true,
  },
  permissions: { type: [String], default: [] },
  isActive: { type: Boolean, default: true },
  isDeleted: { type: Boolean, default: false },
  tokenVersion: { type: Number, default: 0 },
  sessions: { type: [sessionSchema], default: [] },
  lastLoginAt: { type: Date, default: null },
  passwordChangedAt: { type: Date, default: null },
  loginAttempts: { type: Number, default: 0 },
  lockUntil: { type: Date, default: null },
}, { timestamps: true });

internalAdminSchema.pre("save", async function () {
  if (this.isModified("password")) this.password = await bcrypt.hash(this.password, SALT_ROUNDS);
});

internalAdminSchema.methods.comparePassword = function (password) {
  return bcrypt.compare(password, this.password);
};

internalAdminSchema.methods.isLocked = function () {
  return Boolean(this.lockUntil && this.lockUntil > Date.now());
};

internalAdminSchema.methods.incrementLoginAttempts = async function () {
  if (this.lockUntil && this.lockUntil < Date.now()) {
    this.loginAttempts = 1;
    this.lockUntil = null;
  } else {
    this.loginAttempts += 1;
    if (this.loginAttempts >= 5) this.lockUntil = new Date(Date.now() + 15 * 60 * 1000);
  }
  // Legacy internal-admin records may predate newly required profile fields.
  // A failed login must still update lockout state without turning a 401 into a
  // schema-validation 500; the seed command performs the profile migration.
  return this.save({ validateBeforeSave: false });
};

internalAdminSchema.set("toJSON", {
  transform(doc, value) {
    delete value.password;
    delete value.sessions;
    return value;
  },
});

internalAdminSchema.index({ isActive: 1, isDeleted: 1, createdAt: -1 });

export const InternalAdmin = mongoose.model("InternalAdmin", internalAdminSchema);
