import assert from "node:assert/strict";
import test from "node:test";
import { requireInternalAdmin } from "../src/middlewares/internal/internalAuth.middleware.js";

test("internal organization access accepts only non-tenant system users", () => {
  let called = false;
  requireInternalAdmin(
    { internalAdmin: { _id: "507f1f77bcf86cd799439011" } },
    {},
    () => { called = true; },
  );
  assert.equal(called, true);
});

test("tenant users cannot access internal organization APIs", () => {
  assert.throws(
    () => requireInternalAdmin(
      { user: { organizationId: "507f1f77bcf86cd799439011", role: { isSystem: true } } },
      {},
      () => {},
    ),
    (error) => error.statusCode === 403,
  );
});

test("ordinary users cannot access internal organization APIs", () => {
  assert.throws(
    () => requireInternalAdmin(
      { user: { organizationId: null, role: { isSystem: false } } },
      {},
      () => {},
    ),
    (error) => error.statusCode === 403,
  );
});
