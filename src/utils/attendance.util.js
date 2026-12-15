const formatterCache = new Map();
const formatter = (timezone) => {
  if (!formatterCache.has(timezone)) {
    try { formatterCache.set(timezone, new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "long" })); }
    catch { formatterCache.set(timezone, new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "long" })); }
  }
  return formatterCache.get(timezone);
};
const setting = (settings, current, legacy, fallback = 0) => Number(settings?.[current] ?? settings?.[legacy] ?? fallback);
const clockMinutes = (value) => { const [hour, minute] = String(value).split(":").map(Number); return hour * 60 + minute; };

export const getZonedParts = (date = new Date(), timezone = "UTC") => Object.fromEntries(formatter(timezone).formatToParts(date).filter(({ type }) => type !== "literal").map(({ type, value }) => [type, value]));
export const getAttendanceDateForTimezone = (date = new Date(), timezone = "UTC") => { const p = getZonedParts(date, timezone); return `${p.year}-${p.month}-${p.day}`; };
export const getAttendanceDate = getAttendanceDateForTimezone;
export const getLocalMinutes = (date, timezone) => { const p = getZonedParts(date, timezone); return Number(p.hour) * 60 + Number(p.minute); };
export const getDateTimeForTimezone = (date, time, timezone = "UTC") => {
  const noon = new Date(`${date}T12:00:00Z`); const local = getZonedParts(noon, timezone); const represented = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), Number(local.hour), Number(local.minute));
  const offset = represented - noon.getTime(); const [hour, minute] = time.split(":").map(Number); const [year, month, day] = date.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, hour, minute) - offset);
};
export const durationMinutes = (start, end) => { const value = Math.floor((new Date(end).getTime() - new Date(start).getTime()) / 60000); return Number.isFinite(value) ? Math.max(value, 0) : 0; };
export const totalBreakMinutes = (breaks = []) => breaks.reduce((sum, item) => sum + (item.endedAt ? durationMinutes(item.startedAt, item.endedAt) : 0), 0);
export const calculateWorkingMinutes = (checkInAt, checkOutAt, breakMinutes = 0) => Math.max(durationMinutes(checkInAt, checkOutAt) - Number(breakMinutes || 0), 0);
export const calculateLateMinutes = (checkInAt, settings) => !settings?.lateMarkEnabled ? 0 : Math.max(getLocalMinutes(checkInAt, settings.timezone) - clockMinutes(settings.officeStartTime) - setting(settings, "graceMinutes", "gracePeriodMinutes"), 0);
export const calculateEarlyExitMinutes = (checkOutAt, settings) => !settings?.earlyExitEnabled ? 0 : Math.max(clockMinutes(settings.officeEndTime) - getLocalMinutes(checkOutAt, settings.timezone), 0);
export const calculateOvertimeMinutes = (checkOutAt, settings) => !settings?.overtimeEnabled ? 0 : Math.max(getLocalMinutes(checkOutAt, settings.timezone) - clockMinutes(settings.officeEndTime), 0);
export const calculateAttendanceStatus = (workingMinutes, settings) => {
  if (workingMinutes >= setting(settings, "fullDayMinutes", "fullDayRequiredMinutes", 480)) return "Present";
  if (workingMinutes >= setting(settings, "halfDayMinutes", "halfDayMinimumMinutes", 240)) return "Half Day";
  return workingMinutes > 0 ? "Short Hours" : "Incomplete";
};
export const resolvePunctualityStatus = ({ lateMinutes = 0, earlyExitMinutes = 0 } = {}) => lateMinutes > 0 ? "Late" : earlyExitMinutes > 0 ? "Early" : "On Time";
export const calculatePunctuality = (checkInAt, settings) => resolvePunctualityStatus({ lateMinutes: calculateLateMinutes(checkInAt, settings) });
export const calculateCheckoutStatus = (workingMinutes, _punctuality, settings) => calculateAttendanceStatus(workingMinutes, settings);
export const validateAttendanceTimeRange = (checkInAt, checkOutAt) => {
  const start = checkInAt == null ? null : new Date(checkInAt); const end = checkOutAt == null ? null : new Date(checkOutAt);
  if (start && Number.isNaN(start.getTime())) return { valid: false, message: "Invalid check-in time" };
  if (end && Number.isNaN(end.getTime())) return { valid: false, message: "Invalid check-out time" };
  if (start && end && end < start) return { valid: false, message: "Check-out cannot be earlier than check-in" };
  return { valid: true };
};
export const safeIp = (ip = "") => ip.includes(":") ? `${ip.split(":").slice(0, 4).join(":")}::` : ip.replace(/\.\d+$/, ".0");
