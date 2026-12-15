import test from "node:test";
import assert from "node:assert/strict";
import { PERMISSIONS } from "../src/constants/permissions.js";
import { getAllPermissions } from "../src/controllers/permission.controller.js";

test("all support ticket permissions are exposed by the permission API", async () => {
  let response;
  await getAllPermissions({}, { json(value) { response = value; return value; } });
  const keys = Object.entries(PERMISSIONS).filter(([name]) => name.startsWith("SUPPORT_TICKETS_"));
  assert.equal(keys.length, 12);
  for (const [, value] of keys) assert.equal(response.data[Object.keys(PERMISSIONS).find((key) => PERMISSIONS[key] === value)], value);
  const module = response.modules.find((item) => item.key === "supportTickets");
  assert.equal(module.permissions.length, 12);
});
