import { LeaveSettings } from "../models/leaveSettings.model.js";
import { LeavePolicy } from "../models/leavePolicy.model.js";
import { Employee } from "../models/employee.model.js";
import { AttendanceSettings } from "../models/attendanceSettings.model.js";
import { attendanceHolidays } from "./holiday.service.js";
import { ApiError } from "../utils/ApiError.js";
import { addCalendarDays, dayOfWeek, daysBetween, isCalendarDate } from "../utils/holiday.util.js";

export const calculateChargeableDates = ({ fromDate, toDate, durationType, weekendDays = [], holidayDates = [], excludeWeekends = true, excludeHolidays = true }) => {
  if (!isCalendarDate(fromDate) || !isCalendarDate(toDate) || fromDate > toDate) throw new ApiError(422, "Invalid leave date range");
  if (durationType !== "full_day" && fromDate !== toDate) throw new ApiError(422, "Half-day leave must start and end on the same date");
  const dates = []; for (let date = fromDate; date <= toDate; date = addCalendarDays(date, 1)) dates.push(date);
  const weekends = new Set(weekendDays); const holidays = new Set(holidayDates); const excludedWeekendDates = []; const excludedHolidayDates = []; const chargeableDates = [];
  dates.forEach((date) => { if (excludeWeekends && weekends.has(dayOfWeek(date))) excludedWeekendDates.push(date); else if (excludeHolidays && holidays.has(date)) excludedHolidayDates.push(date); else chargeableDates.push(date); });
  if (!chargeableDates.length) throw new ApiError(422, "No chargeable leave days remain after excluding weekends and holidays");
  return { requestedCalendarDays: daysBetween(fromDate, toDate) + 1, excludedWeekendDates, excludedHolidayDates, chargeableDates, totalDays: durationType === "full_day" ? chargeableDates.length : 0.5 };
};

export const calculateLeaveDays = async ({ organizationId, fromDate, toDate, durationType, leaveTypeId, employeeId }) => {
  if (!isCalendarDate(fromDate) || !isCalendarDate(toDate) || fromDate > toDate) throw new ApiError(422, "Invalid leave date range");
  if (durationType !== "full_day" && fromDate !== toDate) throw new ApiError(422, "Half-day leave must start and end on the same date");
  const [settings, employee, attendanceSettings] = await Promise.all([LeaveSettings.findOne({ organizationId }).lean(), Employee.findOne({ _id: employeeId, organizationId, status: "active" }).select("workLocationId employmentType dateOfJoining").lean(), AttendanceSettings.findOne({ organizationId }).lean()]);
  if (!employee) throw new ApiError(404, "Eligible employee not found"); if (employee.dateOfJoining && fromDate < employee.dateOfJoining) throw new ApiError(422, "Leave cannot start before the employee joining date"); const policy = await LeavePolicy.findOne({ organizationId, isActive: true, applicableEmploymentTypes: employee.employmentType, effectiveFrom: { $lte: fromDate }, $or: [{ effectiveTo: null }, { effectiveTo: { $gte: toDate } }] }).sort({ isDefault: -1, effectiveFrom: -1, _id: 1 }).lean();
  if (!policy) throw new ApiError(409, "No applicable leave policy is configured"); const rule = policy.rules.find((item) => String(item.leaveTypeId) === String(leaveTypeId)); if (!rule) throw new ApiError(422, "Leave type is not included in the applicable policy");
  const weekends = new Set(attendanceSettings?.weekendDays || attendanceSettings?.weeklyOffs || ["Saturday", "Sunday"]); const excludeHolidays = rule.excludeHolidays ?? settings?.excludeHolidaysByDefault ?? true; const holidays = excludeHolidays ? await attendanceHolidays(organizationId, employee.workLocationId, fromDate, toDate) : [];
  return { ...calculateChargeableDates({ fromDate, toDate, durationType, weekendDays: [...weekends], holidayDates: holidays.filter((item) => item.type !== "optional").map((item) => item.date), excludeWeekends: rule.excludeWeekends ?? settings?.excludeWeekendsByDefault, excludeHolidays: rule.excludeHolidays ?? settings?.excludeHolidaysByDefault }), policy, rule, settings };
};
