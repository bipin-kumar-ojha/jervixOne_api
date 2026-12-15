import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { ModuleCategory } from "../src/models/moduleCategory.model.js";
import { Module } from "../src/models/module.model.js";
import { INTERNAL_PERMISSIONS } from "../src/constants/internalPermissions.js";

test("ModuleCategory model validates required fields and categoryKey format", () => {
  // Empty category
  const emptyDoc = new ModuleCategory({});
  const emptyErrors = emptyDoc.validateSync()?.errors;
  assert.ok(emptyErrors?.name);
  assert.ok(emptyErrors?.categoryKey);

  // Invalid key
  const invalidKeyDoc = new ModuleCategory({
    name: "Operations",
    categoryKey: "operations-bad!",
  });
  const keyErrors = invalidKeyDoc.validateSync()?.errors;
  assert.ok(keyErrors?.categoryKey);

  // Valid category
  const validDoc = new ModuleCategory({
    name: "Operations",
    categoryKey: "OPERATIONS",
    description: "Core operational tools",
    icon: "layers",
    placement: "sidebar",
    displayOrder: 1,
    status: "active",
  });
  assert.equal(validDoc.validateSync(), undefined);
  assert.equal(validDoc.placement, "sidebar");
  assert.equal(validDoc.status, "active");
});

test("ModuleCategory model defines unique index on categoryKey", () => {
  const indexes = ModuleCategory.schema.indexes();
  const keyIndex = indexes.find(
    ([keys, options]) => keys.categoryKey === 1 && options?.unique
  );
  assert.ok(keyIndex, "Unique index on categoryKey must be defined");
});

test("Module model supports categoryId reference to ModuleCategory", () => {
  const categoryId = new mongoose.Types.ObjectId();
  const moduleDoc = new Module({
    name: "Attendance",
    moduleCode: "ATTENDANCE",
    route: "/attendance",
    categoryId,
    category: "Operations",
    placement: "sidebar",
  });

  assert.equal(moduleDoc.validateSync(), undefined);
  assert.equal(moduleDoc.categoryId.toString(), categoryId.toString());
});

test("Internal permissions catalog contains all required module category permissions", () => {
  assert.equal(INTERNAL_PERMISSIONS.MODULE_CATEGORY_VIEW, "INTERNAL_MODULE_CATEGORY_VIEW");
  assert.equal(INTERNAL_PERMISSIONS.MODULE_CATEGORY_CREATE, "INTERNAL_MODULE_CATEGORY_CREATE");
  assert.equal(INTERNAL_PERMISSIONS.MODULE_CATEGORY_UPDATE, "INTERNAL_MODULE_CATEGORY_UPDATE");
  assert.equal(INTERNAL_PERMISSIONS.MODULE_CATEGORY_DELETE, "INTERNAL_MODULE_CATEGORY_DELETE");
});

test("Category and module drag & drop grouping logic correctly partitions and sorts", () => {
  const categories = [
    { _id: "cat_1", name: "Organization", categoryKey: "ORGANIZATION", displayOrder: 0 },
    { _id: "cat_2", name: "Management", categoryKey: "MANAGEMENT", displayOrder: 1 },
  ];

  const modules = [
    { _id: "mod_1", name: "Employees", categoryId: "cat_1", displayOrder: 1 },
    { _id: "mod_2", name: "Dashboard", categoryId: "cat_1", displayOrder: 0 },
    { _id: "mod_3", name: "Users", categoryId: "cat_2", displayOrder: 0 },
    { _id: "mod_4", name: "Roles", categoryId: "cat_2", displayOrder: 1 },
  ];

  // Simulator for drag-and-drop grouping
  const grouped = categories.map((cat) => ({
    ...cat,
    modules: modules
      .filter((m) => m.categoryId === cat._id)
      .sort((a, b) => a.displayOrder - b.displayOrder),
  }));

  assert.equal(grouped.length, 2);
  assert.equal(grouped[0].name, "Organization");
  assert.equal(grouped[0].modules[0].name, "Dashboard");
  assert.equal(grouped[0].modules[1].name, "Employees");

  assert.equal(grouped[1].name, "Management");
  assert.equal(grouped[1].modules[0].name, "Users");
  assert.equal(grouped[1].modules[1].name, "Roles");
});
