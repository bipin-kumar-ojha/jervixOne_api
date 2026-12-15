import crypto from "crypto";
import dotenv from "dotenv";
import mongoose from "mongoose";
import { InternalAdmin } from "../models/internal/internalAdmin.model.js";

dotenv.config();

const email = (process.env.INTERNAL_ADMIN_EMAIL || "internal-admin@jervix.com").trim().toLowerCase();
const username = (process.env.INTERNAL_ADMIN_USERNAME || "internal-admin").trim().toLowerCase();
const name = (process.env.INTERNAL_ADMIN_NAME || "Internal Admin").trim();
const configuredPassword = process.env.INTERNAL_ADMIN_PASSWORD?.trim();
const password = configuredPassword || crypto.randomBytes(18).toString("base64url");

if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is required");
if (configuredPassword && configuredPassword.length < 12) throw new Error("INTERNAL_ADMIN_PASSWORD must be at least 12 characters");

try {
  await mongoose.connect(process.env.MONGODB_URI);
  let admin = await InternalAdmin.findOne({ $or: [{ email }, { username }] }).select("+password");
  const created = !admin;

  if (!admin) {
    admin = await InternalAdmin.create({ name, username, email, password, role: "super_admin" });
  } else {
    admin.name = name;
    admin.username = username;
    admin.email = email;
    admin.role = "super_admin";
    admin.isActive = true;
    admin.isDeleted = false;
    admin.loginAttempts = 0;
    admin.lockUntil = null;
    if (configuredPassword) {
      admin.password = configuredPassword;
      admin.tokenVersion += 1;
      admin.sessions = [];
    }
    await admin.save();
  }

  console.log(created ? "Internal super admin created." : "Internal super admin updated.");
  console.log(`Username: ${username}`);
  console.log(`Email: ${email}`);
  console.log(created || configuredPassword ? `Password: ${password}` : "Password: unchanged");
} finally {
  await mongoose.disconnect();
}
