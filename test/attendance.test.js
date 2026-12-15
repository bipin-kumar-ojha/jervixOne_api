import assert from "node:assert/strict";
import test from "node:test";
import { calculateAttendanceStatus, calculateEarlyExitMinutes, calculateLateMinutes, calculateOvertimeMinutes, calculateCheckoutStatus, durationMinutes, getAttendanceDate, totalBreakMinutes, validateAttendanceTimeRange } from "../src/utils/attendance.util.js";
import { parseAttendanceCsv } from "../src/services/attendanceImport.service.js";

test("organization timezone determines attendance date", () => {
  const instant = new Date("2026-07-01T20:00:00.000Z");
  assert.equal(getAttendanceDate(instant, "Asia/Kolkata"), "2026-07-02");
  assert.equal(getAttendanceDate(instant, "America/New_York"), "2026-07-01");
});

test("duration calculations never return negative or NaN", () => {
  assert.equal(durationMinutes("2026-07-01T10:00:00Z", "2026-07-01T09:00:00Z"), 0);
  assert.equal(durationMinutes("invalid", "invalid"), 0);
});

test("working time excludes completed breaks", () => {
  const breaks = [{ startedAt: "2026-07-01T10:00:00Z", endedAt: "2026-07-01T10:30:00Z" }, { startedAt: "2026-07-01T11:00:00Z", endedAt: null }];
  assert.equal(totalBreakMinutes(breaks), 30);
  assert.equal(durationMinutes("2026-07-01T09:00:00Z", "2026-07-01T18:00:00Z") - totalBreakMinutes(breaks), 510);
});

test("checkout calculation distinguishes half and full days", () => {
  const settings = { halfDayMinimumMinutes: 240, fullDayRequiredMinutes: 480 };
  assert.equal(calculateCheckoutStatus(3, "On Time", settings), "Short Hours");
  assert.equal(calculateCheckoutStatus(239, "On Time", settings), "Short Hours");
  assert.equal(calculateCheckoutStatus(479, "On Time", settings), "Half Day");
  assert.equal(calculateCheckoutStatus(480, "On Time", settings), "Present");
  assert.equal(calculateCheckoutStatus(480, "Late", settings), "Present");
});

test("late, early-exit, and overtime calculations use organization settings", () => {
  const settings = { timezone: "UTC", officeStartTime: "09:30", officeEndTime: "18:30", graceMinutes: 10, lateMarkEnabled: true, earlyExitEnabled: true, overtimeEnabled: true };
  assert.equal(calculateLateMinutes(new Date("2026-07-01T09:45:00Z"), settings), 5);
  assert.equal(calculateEarlyExitMinutes(new Date("2026-07-01T18:00:00Z"), settings), 30);
  assert.equal(calculateOvertimeMinutes(new Date("2026-07-01T19:00:00Z"), settings), 30);
});

test("manual time ranges reject checkout before check-in", () => {
  assert.equal(validateAttendanceTimeRange("2026-07-01T10:00:00Z", "2026-07-01T09:59:00Z").valid, false);
  assert.equal(validateAttendanceTimeRange("2026-07-01T10:00:00Z", "2026-07-01T10:01:00Z").valid, true);
});

test("biometric CSV parser preserves duplicate rows for validation", () => {
  const rows = parseAttendanceCsv("employeeCode,date,checkIn,checkOut\nE1,2026-07-01,09:30,18:30\nE1,2026-07-01,09:30,18:30");
  assert.equal(rows.length, 2); assert.equal(rows[1].employeeCode, "E1");
});

test("attendance models declare tenant-safe uniqueness indexes", async () => {
  const { Attendance } = await import("../src/models/attendance.model.js");
  const { AttendanceCorrection } = await import("../src/models/attendanceCorrection.model.js");
  const attendanceIndex = Attendance.schema.indexes().find(([keys]) => keys.organizationId && keys.employeeId && keys.attendanceDate);
  const correctionIndex = AttendanceCorrection.schema.indexes().find(([, options]) => options.partialFilterExpression?.status === "Pending");
  assert.equal(attendanceIndex[1].unique, true);
  assert.equal(correctionIndex[1].unique, true);
});

test("attendance settings permissions are registered in the permission catalog", async () => {
  const { PERMISSIONS } = await import("../src/constants/permissions.js");
  const { getAllPermissions } = await import("../src/controllers/permission.controller.js"); let response;
  await getAllPermissions({}, { json: (value) => { response = value; return value; } });
  const attendance = response.modules.find((module) => module.key === "attendance");
  assert.ok(attendance); assert.ok(attendance.permissions.some((item) => item.key === PERMISSIONS.ATTENDANCE_SETTINGS_VIEW));
  assert.ok(attendance.permissions.some((item) => item.key === PERMISSIONS.ATTENDANCE_SETTINGS_UPDATE));
});
