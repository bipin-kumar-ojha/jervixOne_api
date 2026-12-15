import { Employee } from "../models/employee.model.js";
import { Attendance } from "../models/attendance.model.js";
import { getDateTimeForTimezone, validateAttendanceTimeRange } from "../utils/attendance.util.js";

const splitCsvLine = (line) => { const cells = []; let value = ""; let quoted = false; for (let i = 0; i < line.length; i += 1) { const char = line[i]; if (char === '"' && quoted && line[i + 1] === '"') { value += '"'; i += 1; } else if (char === '"') quoted = !quoted; else if (char === "," && !quoted) { cells.push(value.trim()); value = ""; } else value += char; } cells.push(value.trim()); return cells; };
export const parseAttendanceCsv = (text) => {
  const lines = String(text || "").replace(/^\uFEFF/, "").split(/\r?\n/).filter((line) => line.trim());
  if (!lines.length) return [];
  const headers = splitCsvLine(lines.shift()).map((item) => item.trim()); const required = ["employeeCode", "date", "checkIn", "checkOut"];
  if (required.some((item) => !headers.includes(item))) throw new Error(`CSV headers must be: ${required.join(",")}`);
  return lines.map((line, index) => Object.fromEntries(headers.map((header, cell) => [header, splitCsvLine(line)[cell] || ""]))).map((row, index) => ({ ...row, rowNumber: index + 2 }));
};
export const validateImportRows = async ({ organizationId, rows, timezone = "UTC" }) => {
  const codes = [...new Set(rows.map((row) => row.employeeCode).filter(Boolean))];
  const employees = await Employee.find({ organizationId, employeeId: { $in: codes } }).select("_id employeeId").lean(); const employeeByCode = new Map(employees.map((employee) => [employee.employeeId, employee]));
  const seen = new Set(); const results = [];
  for (const row of rows) {
    const errors = []; const key = `${row.employeeCode}|${row.date}`; const employee = employeeByCode.get(row.employeeCode);
    if (!row.employeeCode) errors.push("Missing employee code"); else if (!employee) errors.push("Unknown employee");
    const parsedDate = new Date(`${row.date}T00:00:00Z`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== row.date) errors.push("Invalid date");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.checkIn || "")) errors.push("Invalid check-in time");
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(row.checkOut || "")) errors.push("Invalid check-out time");
    if (!errors.length && !validateAttendanceTimeRange(getDateTimeForTimezone(row.date, row.checkIn, timezone), getDateTimeForTimezone(row.date, row.checkOut, timezone)).valid) errors.push("Check-out cannot be earlier than check-in");
    if (seen.has(key)) errors.push("Duplicate row in CSV"); seen.add(key);
    let existing = null; if (employee && /^\d{4}-\d{2}-\d{2}$/.test(row.date)) existing = await Attendance.findOne({ organizationId, employeeId: employee._id, attendanceDate: row.date }).select("_id source").lean();
    results.push({ ...row, employeeId: employee?._id || null, checkInAt: errors.length ? null : getDateTimeForTimezone(row.date, row.checkIn, timezone), checkOutAt: errors.length ? null : getDateTimeForTimezone(row.date, row.checkOut, timezone), status: errors.length ? "invalid" : existing ? "conflict" : "valid", errors, existing: existing ? { id: existing._id, source: existing.source } : null });
  }
  return results;
};
