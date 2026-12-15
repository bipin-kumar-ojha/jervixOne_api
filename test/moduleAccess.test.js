import assert from "node:assert/strict";
import test from "node:test";
import { ModuleDefinition } from "../src/models/internal/moduleDefinition.model.js";
import { OrganizationModuleAccess } from "../src/models/internal/organizationModuleAccess.model.js";
import { MODULE_STATUS } from "../src/constants/modules.js";

test("module status enum constants are defined", () => {
  assert.equal(MODULE_STATUS.ACTIVE, "active");
  assert.equal(MODULE_STATUS.INACTIVE, "inactive");
  assert.equal(MODULE_STATUS.COMING_SOON, "coming_soon");
  assert.equal(MODULE_STATUS.DEPRECATED, "deprecated");
});

test("organization module overrides are unique per organization and module", () => {
  const index = OrganizationModuleAccess.schema.indexes().find(
    ([keys, options]) =>
      keys.organizationId === 1 && keys.moduleKey === 1 && options.unique
  );
  assert.ok(index);
  assert.equal(
    OrganizationModuleAccess.schema.path("updatedBy").options.ref,
    "InternalAdmin"
  );
});

test("module definitions constrain status and module keys", () => {
  const invalid = new ModuleDefinition({
    key: "Invalid Key",
    name: "Invalid",
    status: "removed",
  });
  const errors = invalid.validateSync().errors;
  assert.ok(errors.key);
  assert.ok(errors.status);
});
