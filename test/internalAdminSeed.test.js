import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

test("internal admin seed uses the dedicated model and has no committed password", async () => {
  const source = await readFile(new URL("../src/scripts/seedSuperAdmin.js", import.meta.url), "utf8");
  assert.match(source, /InternalAdmin/);
  assert.doesNotMatch(source, /models\/user\.model/);
  assert.match(source, /INTERNAL_ADMIN_PASSWORD/);
  assert.match(source, /INTERNAL_ADMIN_USERNAME/);
  assert.doesNotMatch(source, /Jervix@123/);
});
