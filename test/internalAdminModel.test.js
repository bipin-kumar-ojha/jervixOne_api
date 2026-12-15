import assert from "node:assert/strict";
import test from "node:test";
import { InternalAdmin } from "../src/models/internal/internalAdmin.model.js";

test("internal admin usernames are required and constrained", () => {
  const missing = new InternalAdmin({ name: "Internal Admin", email: "admin@example.com", password: "password123456" });
  assert.ok(missing.validateSync().errors.username);

  const invalid = new InternalAdmin({ name: "Internal Admin", username: "Invalid Username", email: "admin@example.com", password: "password123456" });
  assert.ok(invalid.validateSync().errors.username);

  const valid = new InternalAdmin({ name: "Internal Admin", username: "internal-admin", email: "admin@example.com", password: "password123456" });
  assert.equal(valid.validateSync(), undefined);
});

test("failed-login tracking can update legacy internal admins before username migration", async () => {
  const admin = new InternalAdmin({
    name: "Legacy Internal Admin",
    email: "legacy@example.com",
    password: "password123456",
  });
  admin.$isNew = false;
  admin.save = async (options) => options;
  const options = await admin.incrementLoginAttempts();
  assert.equal(options.validateBeforeSave, false);
  assert.equal(admin.loginAttempts, 1);
});
