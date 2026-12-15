import test from "node:test";
import assert from "node:assert/strict";
import { calculateDueAt, csvValue, getSlaMetrics } from "../src/utils/supportTicket.util.js";

test("support SLA deadline uses calendar minutes", () => {
  assert.equal(calculateDueAt("2026-07-30T07:00:00.000Z", 240).toISOString(), "2026-07-30T11:00:00.000Z");
});
test("support SLA metrics distinguish due soon, met, and missed", () => {
  const base={slaStartedAt:new Date("2026-07-30T07:00:00Z"),dueAt:new Date("2026-07-30T11:00:00Z"),slaMinutes:240};
  assert.equal(getSlaMetrics(base,new Date("2026-07-30T10:30:00Z")).slaStatus,"due_soon");
  assert.equal(getSlaMetrics({...base,resolvedAt:new Date("2026-07-30T10:00:00Z")}).slaStatus,"met");
  assert.equal(getSlaMetrics({...base,resolvedAt:new Date("2026-07-30T12:00:00Z")}).slaStatus,"missed");
});
test("CSV values neutralize spreadsheet formulas", () => assert.equal(csvValue("=1+1"), "\"'=1+1\""));
