import express from "express";
import { body, query, param } from "express-validator";
import {
  createCategory,
  listCategories,
  getCategory,
  updateCategory,
  deleteCategory,
  reorderCategoriesAndModules,
} from "../../controllers/internal/moduleCategory.controller.js";
import { internalAuthMiddleware } from "../../middlewares/internal/internalAuthToken.middleware.js";
import { requireInternalAdmin } from "../../middlewares/internal/internalAuth.middleware.js";
import { requireInternalPermission } from "../../middlewares/internal/internalPermission.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";
import { INTERNAL_PERMISSIONS as P } from "../../constants/internalPermissions.js";


const router = express.Router();

router.use(internalAuthMiddleware, requireInternalAdmin);

// Drag & Drop Bulk Reorder endpoint (placed before /:id)
router.put(
  "/reorder",
  requireInternalPermission(P.MODULE_CATEGORY_UPDATE),
  [
    body("categories").isArray().withMessage("categories must be an array"),
  ],
  validateRequest,
  reorderCategoriesAndModules
);

// Create Category
router.post(
  "/",
  requireInternalPermission(P.MODULE_CATEGORY_CREATE),
  [
    body("name").isString().trim().isLength({ min: 2, max: 100 }).withMessage("Name must be between 2 and 100 characters"),
    body("categoryKey").isString().trim().isLength({ min: 2, max: 50 }).matches(/^[A-Za-z0-9_]+$/).withMessage("Category key must be alphanumeric with underscores"),
    body("description").optional().isString().trim().isLength({ max: 500 }),
    body("icon").optional().isString().trim(),
    body("placement").optional().isIn(["sidebar", "workspace", "settings", "all"]).withMessage("Invalid placement"),
    body("displayOrder").optional().isInt({ min: 0 }).toInt(),
    body("status").optional().isIn(["active", "inactive"]).withMessage("Invalid status"),
  ],
  validateRequest,
  createCategory
);

// List Categories with populated modules
router.get(
  "/",
  requireInternalPermission(P.MODULE_CATEGORY_VIEW),
  [
    query("search").optional().isString().trim(),
    query("placement").optional().isIn(["sidebar", "workspace", "settings", "all"]),
    query("status").optional().isIn(["active", "inactive"]),
  ],
  validateRequest,
  listCategories
);

// Get single category
router.get(
  "/:id",
  requireInternalPermission(P.MODULE_CATEGORY_VIEW),
  getCategory
);

// Update category
router.put(
  "/:id",
  requireInternalPermission(P.MODULE_CATEGORY_UPDATE),
  [
    body("name").optional().isString().trim().isLength({ min: 2, max: 100 }),
    body("description").optional().isString().trim().isLength({ max: 500 }),
    body("icon").optional().isString().trim(),
    body("placement").optional().isIn(["sidebar", "workspace", "settings", "all"]),
    body("displayOrder").optional().isInt({ min: 0 }).toInt(),
    body("status").optional().isIn(["active", "inactive"]),
  ],
  validateRequest,
  updateCategory
);

// Delete category
router.delete(
  "/:id",
  requireInternalPermission(P.MODULE_CATEGORY_DELETE),
  deleteCategory
);

export default router;
