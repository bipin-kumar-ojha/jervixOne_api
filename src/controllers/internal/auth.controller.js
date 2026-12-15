import crypto from "crypto";
import jwt from "jsonwebtoken";
import { InternalAdmin } from "../../models/internal/internalAdmin.model.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { logAudit } from "../../services/audit.service.js";
import { PERMISSIONS } from "../../constants/permissions.js";

const tokenOptions = { issuer: "jervix-api", audience: "jervix-internal-admin", algorithm: "HS256" };
const roleName = (role) => ({ super_admin: "Internal Super Admin", admin: "Internal Admin", support: "Internal Support" })[role] || role;
const effectivePermissions = (admin) => admin.role === "super_admin" ? Object.values(PERMISSIONS) : admin.permissions;
const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

const publicAdmin = (admin) => ({
  id: admin._id,
  name: admin.name,
  username: admin.username,
  email: admin.email,
  accountType: "internal",
  role: {
    name: roleName(admin.role),
    key: admin.role,
    permissions: effectivePermissions(admin),
    isSystem: true,
  },
});

const signTokens = (admin) => ({
  accessToken: jwt.sign(
    { sub: admin._id.toString(), tv: admin.tokenVersion, type: "access", scope: "internal" },
    env.jwtSecret,
    { ...tokenOptions, expiresIn: env.jwtExpiresIn },
  ),
  refreshToken: jwt.sign(
    { sub: admin._id.toString(), type: "refresh", scope: "internal" },
    env.jwtRefreshSecret,
    { ...tokenOptions, expiresIn: env.jwtRefreshExpiresIn },
  ),
});

export const login = asyncHandler(async (req, res) => {
  const identifier = String(req.body.identifier || req.body.email || req.body.username).toLowerCase().trim();
  const admin = await InternalAdmin.findOne({
    $or: [{ email: identifier }, { username: identifier }],
    isActive: true,
    isDeleted: false,
  }).select("+password name username email role permissions tokenVersion loginAttempts lockUntil");

  if (!admin) {
    await logAudit({ action: "INTERNAL_LOGIN_FAILED", resource: "InternalAuth", metadata: { identifier }, req });
    throw new ApiError(401, "Invalid email or password");
  }
  if (admin.isLocked()) throw new ApiError(423, "Account locked due to multiple failed login attempts. Try again later.");
  if (!await admin.comparePassword(req.body.password)) {
    await admin.incrementLoginAttempts();
    await logAudit({ userId: admin._id, action: "INTERNAL_LOGIN_FAILED", resource: "InternalAuth", req });
    throw new ApiError(401, "Invalid email or password");
  }

  const tokens = signTokens(admin);
  await InternalAdmin.updateOne({ _id: admin._id }, {
    $set: { loginAttempts: 0, lockUntil: null, lastLoginAt: new Date() },
    $push: { sessions: { token: hashToken(tokens.refreshToken), ip: req.ip, userAgent: req.headers["user-agent"] } },
  });
  await logAudit({ userId: admin._id, action: "INTERNAL_LOGIN_SUCCESS", resource: "InternalAuth", req });
  res.status(200).json({ success: true, ...tokens, user: publicAdmin(admin) });
});

export const refresh = asyncHandler(async (req, res) => {
  if (!req.body.refreshToken) throw new ApiError(401, "Refresh token required");

  let decoded;
  try {
    decoded = jwt.verify(req.body.refreshToken, env.jwtRefreshSecret, tokenOptions);
  } catch {
    throw new ApiError(401, "Invalid refresh token");
  }
  if (decoded.type !== "refresh" || decoded.scope !== "internal") throw new ApiError(401, "Invalid refresh token");

  const admin = await InternalAdmin.findOne({ _id: decoded.sub, isActive: true, isDeleted: false })
    .select("+sessions.token name email role permissions tokenVersion");
  if (!admin) throw new ApiError(401, "Invalid refresh token");

  const session = admin.sessions.find((item) => item.token === hashToken(req.body.refreshToken));
  if (!session) {
    admin.tokenVersion += 1;
    admin.sessions = [];
    await admin.save({ validateBeforeSave: false });
    throw new ApiError(401, "Refresh token mismatch");
  }

  const tokens = signTokens(admin);
  session.token = hashToken(tokens.refreshToken);
  await admin.save({ validateBeforeSave: false });
  res.status(200).json({ success: true, ...tokens });
});

export const me = asyncHandler(async (req, res) => {
  const admin = await InternalAdmin.findById(req.internalAdmin._id).select("name username email role permissions lastLoginAt createdAt");
  if (!admin) throw new ApiError(404, "Internal admin not found");
  res.status(200).json({ success: true, data: { user: { ...publicAdmin(admin), lastLoginAt: admin.lastLoginAt, createdAt: admin.createdAt } } });
});

export const logout = asyncHandler(async (req, res) => {
  await InternalAdmin.updateOne(
    { _id: req.internalAdmin._id },
    { $inc: { tokenVersion: 1 }, $set: { sessions: [] } },
  );
  await logAudit({ userId: req.internalAdmin._id, action: "INTERNAL_LOGOUT", resource: "InternalAuth", req });
  res.status(200).json({ success: true, message: "Logged out successfully" });
});
