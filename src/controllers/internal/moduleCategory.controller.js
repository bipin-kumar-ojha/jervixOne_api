import mongoose from "mongoose";
import { ModuleCategory } from "../../models/moduleCategory.model.js";
import { Module } from "../../models/module.model.js";
import { asyncHandler } from "../../utils/asyncHandler.js";
import { ApiError } from "../../utils/ApiError.js";
import { logAudit } from "../../services/audit.service.js";

/**
 * POST /api/v1/internal/module-categories
 * Create a new module category.
 */
export const createCategory = asyncHandler(async (req, res) => {
  const {
    name,
    categoryKey,
    description = "",
    icon = "folder",
    placement = "sidebar",
    displayOrder = 0,
    status = "active",
  } = req.body;

  if (!name || !categoryKey) {
    throw new ApiError(400, "name and categoryKey are required");
  }

  const normalizedKey = String(categoryKey).trim().toUpperCase();
  if (!/^[A-Z0-9_]+$/.test(normalizedKey)) {
    throw new ApiError(400, "categoryKey must contain only uppercase alphanumeric characters and underscores");
  }

  const existing = await ModuleCategory.findOne({ categoryKey: normalizedKey });
  if (existing) {
    throw new ApiError(409, `Category key '${normalizedKey}' already exists`);
  }

  const category = await ModuleCategory.create({
    name: name.trim(),
    categoryKey: normalizedKey,
    description: description.trim(),
    icon: icon.trim() || "folder",
    placement: placement || "sidebar",
    displayOrder: Number(displayOrder) || 0,
    status: status || "active",
    createdBy: req.internalAdmin?._id || null,
    updatedBy: req.internalAdmin?._id || null,
  });

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_CATEGORY_CREATED",
    resource: "ModuleCategory",
    resourceId: category._id,
    metadata: { categoryKey: category.categoryKey, name: category.name },
    req,
  });

  res.status(201).json({
    success: true,
    message: "Module category created successfully",
    data: { category },
  });
});

/**
 * GET /api/v1/internal/module-categories
 * Lists categories populated with their assigned modules sorted by displayOrder.
 */
export const listCategories = asyncHandler(async (req, res) => {
  const search = req.query.search?.trim();
  const placement = req.query.placement?.trim();
  const status = req.query.status?.trim();

  const query = {};

  if (status) query.status = status;
  if (placement && placement !== "all") query.placement = placement;
  if (search) {
    query.$or = [
      { name: { $regex: search, $options: "i" } },
      { categoryKey: { $regex: search, $options: "i" } },
      { description: { $regex: search, $options: "i" } },
    ];
  }

  const categories = await ModuleCategory.find(query)
    .sort({ displayOrder: 1, name: 1 })
    .lean();

  const allModules = await Module.find().sort({ displayOrder: 1, name: 1 }).lean();

  const categoryMap = new Map();
  for (const cat of categories) {
    categoryMap.set(cat._id.toString(), {
      ...cat,
      modules: [],
    });
  }

  const unassignedModules = [];

  for (const mod of allModules) {
    const catId = mod.categoryId ? mod.categoryId.toString() : null;
    if (catId && categoryMap.has(catId)) {
      categoryMap.get(catId).modules.push(mod);
    } else {
      // Fallback match by category name or unassigned
      const matchingCat = categories.find(
        (c) => c.name.toLowerCase() === (mod.category || "").toLowerCase()
      );
      if (matchingCat) {
        categoryMap.get(matchingCat._id.toString()).modules.push(mod);
      } else {
        unassignedModules.push(mod);
      }
    }
  }

  const result = Array.from(categoryMap.values()).map((cat) => ({
    ...cat,
    modules: cat.modules.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
  }));

  res.status(200).json({
    success: true,
    data: {
      categories: result,
      unassignedModules: unassignedModules.sort((a, b) => (a.displayOrder ?? 0) - (b.displayOrder ?? 0)),
      total: categories.length,
    },
  });
});

/**
 * GET /api/v1/internal/module-categories/:id
 * Get single category with its modules.
 */
export const getCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isMongoId = mongoose.Types.ObjectId.isValid(id);

  const query = isMongoId
    ? { _id: id }
    : { categoryKey: id.trim().toUpperCase() };

  const category = await ModuleCategory.findOne(query).lean();
  if (!category) {
    throw new ApiError(404, "Module category not found");
  }

  const modules = await Module.find({
    $or: [{ categoryId: category._id }, { category: category.name }],
  })
    .sort({ displayOrder: 1, name: 1 })
    .lean();

  res.status(200).json({
    success: true,
    data: {
      category: {
        ...category,
        modules,
      },
    },
  });
});

/**
 * PUT /api/v1/internal/module-categories/:id
 * Update category details.
 */
export const updateCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isMongoId = mongoose.Types.ObjectId.isValid(id);

  const query = isMongoId
    ? { _id: id }
    : { categoryKey: id.trim().toUpperCase() };

  const category = await ModuleCategory.findOne(query);
  if (!category) {
    throw new ApiError(404, "Module category not found");
  }

  const allowedUpdates = ["name", "description", "icon", "placement", "displayOrder", "status"];
  const oldName = category.name;

  for (const field of allowedUpdates) {
    if (req.body[field] !== undefined) {
      category[field] = req.body[field];
    }
  }

  category.updatedBy = req.internalAdmin?._id || null;
  await category.save();

  // If name changed, synchronize category name string on child modules
  if (req.body.name && req.body.name !== oldName) {
    await Module.updateMany(
      { categoryId: category._id },
      { $set: { category: category.name } }
    );
  }

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_CATEGORY_UPDATED",
    resource: "ModuleCategory",
    resourceId: category._id,
    metadata: { categoryKey: category.categoryKey, updates: req.body },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Module category updated successfully",
    data: { category },
  });
});

/**
 * DELETE /api/v1/internal/module-categories/:id
 * Safe delete category (unlinks child modules).
 */
export const deleteCategory = asyncHandler(async (req, res) => {
  const { id } = req.params;
  const isMongoId = mongoose.Types.ObjectId.isValid(id);

  const query = isMongoId
    ? { _id: id }
    : { categoryKey: id.trim().toUpperCase() };

  const category = await ModuleCategory.findOne(query);
  if (!category) {
    throw new ApiError(404, "Module category not found");
  }

  // Unlink child modules
  await Module.updateMany(
    { categoryId: category._id },
    { $set: { categoryId: null, category: "General" } }
  );

  await ModuleCategory.findByIdAndDelete(category._id);

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_CATEGORY_DELETED",
    resource: "ModuleCategory",
    resourceId: category._id,
    metadata: { categoryKey: category.categoryKey, name: category.name },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Module category deleted and child modules unlinked successfully",
  });
});

/**
 * PUT /api/v1/internal/module-categories/reorder
 * Bulk updates display order for categories and moves/reorders modules within categories (Drag & Drop persistence).
 */
export const reorderCategoriesAndModules = asyncHandler(async (req, res) => {
  const { categories = [] } = req.body;

  if (!Array.isArray(categories)) {
    throw new ApiError(400, "categories must be an array");
  }

  const bulkCategoryOps = [];
  const bulkModuleOps = [];

  for (let catIndex = 0; catIndex < categories.length; catIndex++) {
    const catItem = categories[catIndex];
    if (!catItem.categoryId) continue;

    const catDisplayOrder = catItem.displayOrder !== undefined ? Number(catItem.displayOrder) : catIndex;

    bulkCategoryOps.push({
      updateOne: {
        filter: { _id: catItem.categoryId },
        update: { $set: { displayOrder: catDisplayOrder, updatedBy: req.internalAdmin?._id || null } },
      },
    });

    if (Array.isArray(catItem.modules)) {
      for (let modIndex = 0; modIndex < catItem.modules.length; modIndex++) {
        const modItem = catItem.modules[modIndex];
        const modId = modItem.moduleId || modItem._id;
        if (!modId) continue;

        const modDisplayOrder = modItem.displayOrder !== undefined ? Number(modItem.displayOrder) : modIndex;

        bulkModuleOps.push({
          updateOne: {
            filter: { _id: modId },
            update: {
              $set: {
                categoryId: catItem.categoryId,
                displayOrder: modDisplayOrder,
                updatedBy: req.internalAdmin?._id || null,
              },
            },
          },
        });
      }
    }
  }

  if (bulkCategoryOps.length > 0) {
    await ModuleCategory.bulkWrite(bulkCategoryOps);
  }

  if (bulkModuleOps.length > 0) {
    await Module.bulkWrite(bulkModuleOps);
  }

  await logAudit({
    userId: req.internalAdmin?._id,
    action: "INTERNAL_MODULE_CATEGORIES_REORDERED",
    resource: "ModuleCategory",
    metadata: { categoriesCount: categories.length },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Categories and modules reordered successfully",
  });
});

export default {
  createCategory,
  listCategories,
  getCategory,
  updateCategory,
  deleteCategory,
  reorderCategoriesAndModules,
};
