import assert from "node:assert/strict";
import test from "node:test";
import { PERMISSIONS } from "../src/constants/permissions.js";
import { getAllPermissions } from "../src/controllers/permission.controller.js";

test("holiday permissions are exposed in the permission registry and module catalog", async () => {
  const expected = ["holidays.view", "holidays.create", "holidays.update", "holidays.delete"];
  assert.deepEqual([
    PERMISSIONS.HOLIDAYS_VIEW,
    PERMISSIONS.HOLIDAYS_CREATE,
    PERMISSIONS.HOLIDAYS_UPDATE,
    PERMISSIONS.HOLIDAYS_DELETE,
  ], expected);

  let payload;
  await getAllPermissions({}, { json(value) { payload = value; return value; } });
  const module = payload.modules.find((item) => item.key === "holidays");
  assert.equal(module.name, "Holiday Calendar");
  assert.deepEqual(module.permissions.map((item) => item.key), expected);
});
