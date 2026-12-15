import { hasModuleAccess } from "../services/moduleAccess.service.js";
import { ApiError } from "../utils/ApiError.js";

/**
 * Middleware that verifies the authenticated user's organization has access to the specified module.
 * Checks Global Module Status -> Subscription Plan -> Organization Overrides.
 *
 * @param {string} moduleCode The unique module code (e.g. "ATTENDANCE", "PROJECTS", "LEAVE_MANAGEMENT")
 */
export const requireModule = (moduleCode) => async (req, res, next) => {
  try {
    if (!req.user?._id) {
      throw new ApiError(401, "Unauthorized");
    }

    const organizationId = req.user?.organizationId;
    if (!organizationId) {
      throw new ApiError(400, "No organization linked to your account");
    }

    const allowed = await hasModuleAccess(organizationId, moduleCode);
    if (!allowed) {
      const error = new ApiError(
        403,
        "This module is not available for your organization.",
        true,
        "MODULE_DISABLED"
      );
      throw error;
    }

    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Backward-compatible alias for existing routes using requireOrganizationModule.
 */
export const requireOrganizationModule = (moduleCode) => requireModule(moduleCode);
