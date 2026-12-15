import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { Module } from "../src/models/module.model.js";
import { PlanModule } from "../src/models/planModule.model.js";
import { OrganizationModule } from "../src/models/organizationModule.model.js";
import { INTERNAL_PERMISSIONS } from "../src/constants/internalPermissions.js";
import { normalizeModuleCode, resolveModuleCandidates } from "../src/services/moduleAccess.service.js";
import { requireModule } from "../src/middlewares/moduleAccess.middleware.js";
import { requireInternalPermission } from "../src/middlewares/internal/internalPermission.middleware.js";
import { syncPlanModules } from "../src/controllers/internal/subscriptionPlan.controller.js";

test("Module model validates required fields and moduleCode format", () => {
  // Missing required fields
  const emptyDoc = new Module({});
  const emptyErrors = emptyDoc.validateSync()?.errors;
  assert.ok(emptyErrors?.name);
  assert.ok(emptyErrors?.moduleCode);
  assert.ok(emptyErrors?.route);

  // Invalid moduleCode (lowercase, special characters)
  const invalidCodeDoc = new Module({
    name: "Attendance",
    moduleCode: "attendance-bad!",
    route: "/attendance",
  });
  const codeErrors = invalidCodeDoc.validateSync()?.errors;
  assert.ok(codeErrors?.moduleCode);

  // Invalid status
  const invalidStatusDoc = new Module({
    name: "Attendance",
    moduleCode: "ATTENDANCE",
    route: "/attendance",
    status: "archived",
  });
  const statusErrors = invalidStatusDoc.validateSync()?.errors;
  assert.ok(statusErrors?.status);

  // Invalid placement
  const invalidPlacementDoc = new Module({
    name: "Attendance",
    moduleCode: "ATTENDANCE",
    route: "/attendance",
    placement: "invalid_placement",
  });
  const placementErrors = invalidPlacementDoc.validateSync()?.errors;
  assert.ok(placementErrors?.placement);

  // Valid dynamic module with default placement
  const validDoc = new Module({
    name: "Custom Dynamic Module",
    moduleCode: "CUSTOM_CRM",
    route: "/crm",
    description: "Custom dynamically configured CRM module",
    icon: "briefcase",
    category: "Sales",
    status: "active",
    displayOrder: 1,
    isCore: false,
    isPremium: true,
  });
  assert.equal(validDoc.validateSync(), undefined);
  assert.equal(validDoc.placement, "sidebar");

  // Valid dynamic module with explicit workspace placement
  const workspaceDoc = new Module({
    name: "HR Handbook",
    moduleCode: "HR_HANDBOOK",
    route: "/handbook",
    placement: "workspace",
  });
  assert.equal(workspaceDoc.validateSync(), undefined);
  assert.equal(workspaceDoc.placement, "workspace");

  // Valid dynamic module with settings placement
  const settingsDoc = new Module({
    name: "System Settings",
    moduleCode: "SYSTEM_SETTINGS",
    route: "/settings",
    placement: "settings",
  });
  assert.equal(settingsDoc.validateSync(), undefined);
  assert.equal(settingsDoc.placement, "settings");
});

test("Module model defines unique index on moduleCode and index on placement", () => {
  const indexes = Module.schema.indexes();
  const codeIndex = indexes.find(
    ([keys, options]) => keys.moduleCode === 1 && options?.unique
  );
  assert.ok(codeIndex, "Unique index on moduleCode must be defined");

  const placementIndex = indexes.find(
    ([keys]) => keys.placement === 1
  );
  assert.ok(placementIndex, "Index on placement must be defined");
});

test("PlanModule model defines compound unique index on planId and moduleId", () => {

  const indexes = PlanModule.schema.indexes();
  const compoundIndex = indexes.find(
    ([keys, options]) => keys.planId === 1 && keys.moduleId === 1 && options?.unique
  );
  assert.ok(compoundIndex, "Compound unique index on planId + moduleId must be defined");
});

test("OrganizationModule model defines compound unique index on organizationId and moduleId", () => {
  const indexes = OrganizationModule.schema.indexes();
  const compoundIndex = indexes.find(
    ([keys, options]) =>
      keys.organizationId === 1 && keys.moduleId === 1 && options?.unique
  );
  assert.ok(
    compoundIndex,
    "Compound unique index on organizationId + moduleId must be defined"
  );
});

test("Internal permissions catalog contains all required module management permissions", () => {
  assert.equal(INTERNAL_PERMISSIONS.MODULE_VIEW, "INTERNAL_MODULE_VIEW");
  assert.equal(INTERNAL_PERMISSIONS.MODULE_CREATE, "INTERNAL_MODULE_CREATE");
  assert.equal(INTERNAL_PERMISSIONS.MODULE_UPDATE, "INTERNAL_MODULE_UPDATE");
  assert.equal(INTERNAL_PERMISSIONS.MODULE_DELETE, "INTERNAL_MODULE_DELETE");
  assert.equal(
    INTERNAL_PERMISSIONS.MODULE_STATUS_UPDATE,
    "INTERNAL_MODULE_STATUS_UPDATE"
  );
  assert.equal(INTERNAL_PERMISSIONS.PLAN_MODULE_VIEW, "INTERNAL_PLAN_MODULE_VIEW");
  assert.equal(
    INTERNAL_PERMISSIONS.PLAN_MODULE_UPDATE,
    "INTERNAL_PLAN_MODULE_UPDATE"
  );
  assert.equal(
    INTERNAL_PERMISSIONS.ORGANIZATION_MODULE_VIEW,
    "INTERNAL_ORGANIZATION_MODULE_VIEW"
  );
  assert.equal(
    INTERNAL_PERMISSIONS.ORGANIZATION_MODULE_UPDATE,
    "INTERNAL_ORGANIZATION_MODULE_UPDATE"
  );
});

test("normalizeModuleCode formats input to uppercase trimmed strings dynamically", () => {
  assert.equal(normalizeModuleCode("attendance"), "ATTENDANCE");
  assert.equal(normalizeModuleCode(" ATTENDANCE "), "ATTENDANCE");
  assert.equal(normalizeModuleCode("custom_crm"), "CUSTOM_CRM");
  assert.equal(normalizeModuleCode("  new_feature_2026 "), "NEW_FEATURE_2026");
});

test("resolveModuleCandidates maps module codes, routes, and aliases correctly", () => {
  const invoiceCandidates = resolveModuleCandidates("invoice");
  assert.ok(invoiceCandidates.includes("INVOICE"));
  assert.ok(invoiceCandidates.includes("INVOICES"));

  const leaveCandidates = resolveModuleCandidates("leave");
  assert.ok(leaveCandidates.includes("LEAVE_MANAGEMENT"));
  assert.ok(leaveCandidates.includes("LEAVE"));

  const orgCandidates = resolveModuleCandidates("organization_structure");
  assert.ok(orgCandidates.includes("DEPARTMENTS"));
  assert.ok(orgCandidates.includes("DESIGNATIONS"));
  assert.ok(orgCandidates.includes("TEAMS"));

  const userRolesCandidates = resolveModuleCandidates("users_roles");
  assert.ok(userRolesCandidates.includes("USERS"));
  assert.ok(userRolesCandidates.includes("ROLES"));
});

test("Access Hierarchy Evaluation Scenarios", () => {
  // Pure resolution logic simulator
  const resolveAccess = ({
    moduleStatus,
    planEnabled,
    overrideEnabled,
    overrideExpiresAt = null,
  }) => {
    const isGloballyActive = moduleStatus === "active";
    const isOverrideValid =
      overrideEnabled !== null &&
      overrideEnabled !== undefined &&
      (!overrideExpiresAt || new Date(overrideExpiresAt) > new Date());

    if (isOverrideValid) {
      return isGloballyActive && Boolean(overrideEnabled);
    }
    return isGloballyActive && Boolean(planEnabled);
  };

  // Scenario 1: Active + Plan enabled + No override -> YES
  assert.equal(
    resolveAccess({
      moduleStatus: "active",
      planEnabled: true,
      overrideEnabled: null,
    }),
    true,
    "Scenario 1 must grant access"
  );

  // Scenario 2: Active + Plan disabled + No override -> NO
  assert.equal(
    resolveAccess({
      moduleStatus: "active",
      planEnabled: false,
      overrideEnabled: null,
    }),
    false,
    "Scenario 2 must deny access"
  );

  // Scenario 3: Active + Plan enabled + Override disabled -> NO
  assert.equal(
    resolveAccess({
      moduleStatus: "active",
      planEnabled: true,
      overrideEnabled: false,
    }),
    false,
    "Scenario 3 must deny access when organization override is false"
  );

  // Scenario 4: Inactive + Plan enabled + Override enabled -> NO (Global inactive wins!)
  assert.equal(
    resolveAccess({
      moduleStatus: "inactive",
      planEnabled: true,
      overrideEnabled: true,
    }),
    false,
    "Scenario 4 must deny access when module is globally inactive"
  );

  // Scenario 5: Active + Plan disabled + Override enabled -> YES (Override grants access)
  assert.equal(
    resolveAccess({
      moduleStatus: "active",
      planEnabled: false,
      overrideEnabled: true,
    }),
    true,
    "Scenario 5 must grant access when override enables module"
  );

  // Scenario 6: Deprecated module -> NO regardless of plan or override
  assert.equal(
    resolveAccess({
      moduleStatus: "deprecated",
      planEnabled: true,
      overrideEnabled: true,
    }),
    false,
    "Deprecated module must not be accessible"
  );

  // Scenario 7: Expired override falls back to plan
  const pastDate = new Date(Date.now() - 10000);
  assert.equal(
    resolveAccess({
      moduleStatus: "active",
      planEnabled: true,
      overrideEnabled: false,
      overrideExpiresAt: pastDate,
    }),
    true,
    "Expired override must fall back to plan"
  );
});

test("requireModule middleware rejects requests without authentication with 401", async () => {
  const middleware = requireModule("CUSTOM_MODULE");
  const req = {};
  const res = {};
  let caughtError = null;

  await middleware(req, res, (err) => {
    caughtError = err;
  });

  assert.ok(caughtError);
  assert.equal(caughtError.statusCode, 401);
  assert.equal(caughtError.message, "Unauthorized");
});

test("requireModule middleware rejects requests without organizationId with 400", async () => {
  const middleware = requireModule("CUSTOM_MODULE");
  const req = { user: { _id: new mongoose.Types.ObjectId(), organizationId: null } };
  const res = {};
  let caughtError = null;

  await middleware(req, res, (err) => {
    caughtError = err;
  });

  assert.ok(caughtError);
  assert.equal(caughtError.statusCode, 400);
  assert.equal(caughtError.message, "No organization linked to your account");
});

test("requireInternalPermission middleware denies internal admin lacking required permission", () => {
  const guard = requireInternalPermission(INTERNAL_PERMISSIONS.MODULE_CREATE);

  const req = {
    internalAdmin: {
      role: "support_agent",
      permissions: [INTERNAL_PERMISSIONS.ORGANIZATION_VIEW],
    },
  };
  const res = {};
  let caughtError = null;

  guard(req, res, (err) => {
    caughtError = err;
  });

  assert.ok(caughtError);
  assert.equal(caughtError.statusCode, 403);
  assert.equal(caughtError.code, "INTERNAL_PERMISSION_DENIED");
});

test("requireInternalPermission middleware permits super_admin unconditionally", () => {
  const guard = requireInternalPermission(INTERNAL_PERMISSIONS.MODULE_DELETE);

  const req = {
    internalAdmin: {
      role: "super_admin",
      permissions: [],
    },
  };
  const res = {};
  let passed = false;

  guard(req, res, (err) => {
    if (!err) passed = true;
  });

  assert.equal(passed, true);
});

test("syncPlanModules handles non-array and empty module inputs safely", async () => {
  const planId = new mongoose.Types.ObjectId();
  const nullResult = await syncPlanModules(planId, null);
  assert.deepEqual(nullResult, []);

  const emptyResult = await syncPlanModules(planId, []);
  assert.deepEqual(emptyResult, []);
});
