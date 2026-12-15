import jwt from "jsonwebtoken";
import { User } from "../models/user.model.js";
import { env } from "../config/env.js";
import { ApiError } from "../utils/ApiError.js";

export const authMiddleware = async (req, res, next) => {
  try {
    if (req.user?._id) return next();
    const authHeader = req.headers.authorization;

    if (!authHeader?.startsWith("Bearer ")) {
      throw new ApiError(401, "Unauthorized");
    }

    const token = authHeader.split(" ")[1];

    const decoded = jwt.verify(token, env.jwtSecret, {
      algorithms: ["HS256"],
      issuer: "jervix-api",
      audience: "jervix-app",
    });

    if (decoded.type !== "access") {
      throw new ApiError(401, "Invalid token type");
    }

    const user = await User.findOne({
      _id: decoded.sub,
      isDeleted: false,
      isActive: true,
    })
      .select("email organizationId tokenVersion role")
      .populate("role", "name permissions isSystem organizationId")
      .lean();

    if (!user) {
      throw new ApiError(401, "Unauthorized");
    }

    // 🔐 Token version validation
    if (decoded.tv !== user.tokenVersion) {
      throw new ApiError(401, "Token expired");
    }

    req.user = {
      _id: user._id,
      role: user.role,
      tokenVersion: user.tokenVersion,
      email: user.email,
      organizationId: user.organizationId ?? null,
    };

    next();
  } catch (error) {
    if (error?.name === "TokenExpiredError") {
      return next(new ApiError(401, "Session expired. Please log in again."));
    }
    if (error?.name === "JsonWebTokenError" || error?.name === "NotBeforeError") {
      return next(new ApiError(401, "Invalid access token."));
    }
    next(error);
  }
};

const WEBSITE_ADMIN_EMAIL = "admin@jervix.com";

export const requireWebsiteAdmin = async (req, res, next) => {
  try {
    let email = req.user?.email;

    if (!email && req.user?._id) {
      const user = await User.findById(req.user._id).select("email").lean();
      email = user?.email;
    }

    if (String(email || "").trim().toLowerCase() !== WEBSITE_ADMIN_EMAIL) {
      throw new ApiError(403, "Forbidden: admin access required");
    }

    next();
  } catch (error) {
    next(error);
  }
};
