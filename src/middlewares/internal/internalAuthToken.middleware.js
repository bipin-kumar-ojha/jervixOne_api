import jwt from "jsonwebtoken";
import { InternalAdmin } from "../../models/internal/internalAdmin.model.js";
import { env } from "../../config/env.js";
import { ApiError } from "../../utils/ApiError.js";

export const internalAuthMiddleware = async (req, res, next) => {
  try {
    const header = req.headers.authorization;
    if (!header?.startsWith("Bearer ")) throw new ApiError(401, "Unauthorized");

    const decoded = jwt.verify(header.slice(7), env.jwtSecret, {
      algorithms: ["HS256"],
      issuer: "jervix-api",
      audience: "jervix-internal-admin",
    });
    if (decoded.type !== "access" || decoded.scope !== "internal") {
      throw new ApiError(401, "Invalid internal access token");
    }

    const admin = await InternalAdmin.findOne({
      _id: decoded.sub,
      isActive: true,
      isDeleted: false,
    }).select("name username email role permissions tokenVersion").lean();

    if (!admin || decoded.tv !== admin.tokenVersion) throw new ApiError(401, "Unauthorized");

    req.internalAdmin = admin;
    // Existing audit calls use req.user._id. Keep this request-local alias while
    // the persisted identity remains fully separate from tenant User records.
    req.user = { ...admin, organizationId: null, role: { name: admin.role, isSystem: true } };
    next();
  } catch (error) {
    if (error?.name === "TokenExpiredError") return next(new ApiError(401, "Session expired. Please log in again."));
    if (error?.name === "JsonWebTokenError" || error?.name === "NotBeforeError") {
      return next(new ApiError(401, "Invalid internal access token"));
    }
    next(error);
  }
};
