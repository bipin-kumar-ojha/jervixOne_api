import assert from "node:assert/strict";
import test from "node:test";
import { applicabilityKey, addCalendarDays, dayOfWeek, daysBetween, isCalendarDate } from "../src/utils/holiday.util.js";

test("holiday dates reject invalid calendar days without timezone conversion", () => {
  assert.equal(isCalendarDate("2026-02-29"), false);
  assert.equal(isCalendarDate("2028-02-29"), true);
  assert.equal(isCalendarDate("2026-7-01"), false);
  assert.equal(addCalendarDays("2026-12-31", 1), "2027-01-01");
  assert.equal(daysBetween("2026-07-28", "2026-08-15"), 18);
  assert.equal(dayOfWeek("2026-08-15"), "Saturday");
});

test("applicability fingerprints are stable, unique and order independent", () => {
  assert.equal(applicabilityKey("all", ["ignored"]), "all");
  assert.equal(applicabilityKey("locations", ["b", "a", "b"]), "a,b");
});

test("holiday model declares tenant and race-safe duplicate indexes", async () => {
  const { Holiday } = await import("../src/models/holiday.model.js");
  const indexes = Holiday.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.organizationId && keys.date && keys.status));
  const unique = indexes.find(([, options]) => options.unique);
  assert.deepEqual(unique[0], { organizationId: 1, date: 1, type: 1, applicabilityKey: 1 });
  assert.deepEqual(unique[1].partialFilterExpression, { deletedAt: null });
});

test("employee location remains optional for backward compatibility", async () => {
  const { Employee } = await import("../src/models/employee.model.js");
  assert.equal(Employee.schema.path("workLocationId").options.default, null);
});
