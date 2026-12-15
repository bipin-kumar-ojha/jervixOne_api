import { ApiError } from "../../utils/ApiError.js";
export const requireInternalPermission = (...permissions) => (req, res, next) => {
  const admin = req.internalAdmin;
  if (!admin) return next(new ApiError(401, "Internal authentication required"));
  if (admin.role === "super_admin" || permissions.every((permission) => admin.permissions?.includes(permission))) return next();
  return next(new ApiError(403, "Internal permission denied", true, "INTERNAL_PERMISSION_DENIED"));
};
