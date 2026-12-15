import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import {
  getUserAccessibleModules,
  getUserAccessibleCategories,
  getEffectiveModules,
} from "../services/moduleAccess.service.js";

/**
 * GET /api/v1/modules, /api/modules, /api/v1/org/modules, /api/organization/modules
 * Returns only the active modules that the authenticated user and organization are allowed to use,
 * respecting Global Status -> Subscription Plan -> Organization Override -> User RBAC.
 * Also returns structured categories for dynamic drag-and-drop ordered navigation headers.
 */
export const getCustomerModules = asyncHandler(async (req, res) => {
  const organizationId = req.user?.organizationId;
  if (!organizationId) {
    throw new ApiError(400, "No organization linked to your account");
  }

  const [modules, categories] = await Promise.all([
    getUserAccessibleModules(req.user._id, organizationId),
    getUserAccessibleCategories(req.user._id, organizationId),
  ]);

  res.status(200).json({
    success: true,
    data: modules,
    categories,
  });
});

/**
 * Backward-compatible endpoint handler.
 */
export const myModules = asyncHandler(async (req, res) => {
  const organizationId = req.user?.organizationId;
  if (!organizationId) {
    throw new ApiError(400, "No organization linked to your account");
  }

  const [accessibleModules, categories, rawDetails] = await Promise.all([
    getUserAccessibleModules(req.user._id, organizationId),
    getUserAccessibleCategories(req.user._id, organizationId),
    getEffectiveModules(organizationId),
  ]);

  res.status(200).json({
    success: true,
    data: accessibleModules,
    categories,
    meta: {
      modules: Object.fromEntries(rawDetails.map(({ key, enabled }) => [key, enabled])),
      details: rawDetails,
    },
  });
});

export default {
  getCustomerModules,
  myModules,
};
