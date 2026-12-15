import { Attendance } from "../models/attendance.model.js";
import { AttendanceCorrection } from "../models/attendanceCorrection.model.js";
import { AttendanceSettings } from "../models/attendanceSettings.model.js";
import { Employee } from "../models/employee.model.js";
import { Team } from "../models/team.model.js";
import { AuditLog } from "../models/auditLog.model.js";
import { AttendanceImportBatch } from "../models/attendanceImportBatch.model.js";
import { LeaveRequest } from "../models/leaveRequest.model.js";
import { LeaveSettings } from "../models/leaveSettings.model.js";
import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { logAudit } from "../services/audit.service.js";
import { calculateAttendanceStatus, calculateEarlyExitMinutes, calculateLateMinutes, calculateOvertimeMinutes, calculatePunctuality, calculateWorkingMinutes, durationMinutes, getAttendanceDate, getZonedParts, resolvePunctualityStatus, safeIp, totalBreakMinutes, validateAttendanceTimeRange } from "../utils/attendance.util.js";
import { parseAttendanceCsv, validateImportRows } from "../services/attendanceImport.service.js";
import { attendanceHolidays } from "../services/holiday.service.js";
import { addCalendarDays } from "../utils/holiday.util.js";

const DEFAULT_LIMIT = 20;
const ensureOrg = (req) => {
  if (!req.user?.organizationId) throw new ApiError(400, "No organization linked to your account");
  return req.user.organizationId;
};
const hasPermission = (req, permission) => Boolean(req.user?.role?.isSystem || req.user?.role?.permissions?.includes(permission));
const getEmployee = async (req) => {
  const organizationId = ensureOrg(req);
  const employee = await Employee.findOne({ organizationId, $or: [{ officialEmail: req.user.email }, { personalEmail: req.user.email }] });
  if (!employee) throw new ApiError(404, "Employee record not found for the authenticated user");
  return employee;
};
const getSettings = async (organizationId) => {
  const settings = await AttendanceSettings.findOneAndUpdate({ organizationId }, { $setOnInsert: { organizationId } }, { new: true, upsert: true, setDefaultsOnInsert: true });
  let changed = false;
  [["graceMinutes", "gracePeriodMinutes"], ["fullDayMinutes", "fullDayRequiredMinutes"], ["halfDayMinutes", "halfDayMinimumMinutes"], ["weekendDays", "weeklyOffs"]].forEach(([current, legacy]) => { if (settings[current] == null) { settings[current] = settings[legacy]; changed = true; } });
  if (changed) await settings.save(); return settings;
};
const send = (res, message, data, status = 200, extra = {}) => res.status(status).json({ success: true, message, data, ...extra });
const serialize = (record, extras = {}) => {
  const value = record?.toObject ? record.toObject() : { ...record };
  return {
    id: value._id, organizationId: value.organizationId, employeeId: value.employeeId, attendanceDate: value.attendanceDate,
    checkInAt: value.checkInAt ?? null, checkOutAt: value.checkOutAt ?? value.checkoutAt ?? null,
    state: value.state, status: value.status, punctualityStatus: value.punctualityStatus, source: value.source, channel: value.channel,
    workMode: value.workMode, breaks: value.breaks || [], totalWorkingMinutes: Number(value.totalWorkingMinutes || 0), totalBreakMinutes: Number(value.totalBreakMinutes || 0),
    lateMinutes: Number(value.lateMinutes || 0), earlyExitMinutes: Number(value.earlyExitMinutes || 0), overtimeMinutes: Number(value.overtimeMinutes || 0),
    isLate: Boolean(value.isLate), isEarlyExit: Boolean(value.isEarlyExit), isOvertime: Boolean(value.isOvertime), approvalStatus: value.approvalStatus,
    isManualUpdate: Boolean(value.isManualUpdate), manualUpdateReason: value.manualUpdateReason ?? null, importBatchId: value.importBatchId ?? null,
    checkInNote: value.checkInNote ?? null, checkOutNote: value.checkOutNote ?? value.checkoutNote ?? null, createdAt: value.createdAt, updatedAt: value.updatedAt,
    checkIn: value.checkInAt ?? null, checkOut: value.checkOutAt ?? value.checkoutAt ?? null,
    breakMinutes: Number(value.totalBreakMinutes || 0), workingMinutes: Number(value.totalWorkingMinutes || 0),
    punctuality: value.punctualityStatus ?? "Not Applicable", ...extras,
  };
};
const populateRecord = (query) => query.populate({ path: "employeeId", select: "name employeeId officialEmail department", populate: { path: "department", select: "departmentName name" } });
const teamMapFor = async (organizationId, employeeIds) => {
  const teams = await Team.find({ organizationId, $or: [{ members: { $in: employeeIds } }, { teamLead: { $in: employeeIds } }] }).select("teamName members teamLead").lean();
  const map = new Map();
  teams.forEach((team) => [...team.members, team.teamLead].filter(Boolean).forEach((id) => { if (!map.has(String(id))) map.set(String(id), team.teamName); }));
  return map;
};
const recalculate = (record, settings) => {
  record.totalBreakMinutes = totalBreakMinutes(record.breaks);
  if (record.checkInAt && record.checkOutAt) {
    record.totalWorkingMinutes = calculateWorkingMinutes(record.checkInAt, record.checkOutAt, record.totalBreakMinutes);
    record.lateMinutes = calculateLateMinutes(record.checkInAt, settings); record.earlyExitMinutes = calculateEarlyExitMinutes(record.checkOutAt, settings); record.overtimeMinutes = calculateOvertimeMinutes(record.checkOutAt, settings);
    record.isLate = record.lateMinutes > 0; record.isEarlyExit = record.earlyExitMinutes > 0; record.isOvertime = record.overtimeMinutes > 0;
    record.punctualityStatus = resolvePunctualityStatus(record); record.status = calculateAttendanceStatus(record.totalWorkingMinutes, settings); record.state = "checked_out";
  } else if (record.checkInAt) {
    record.punctualityStatus = calculatePunctuality(record.checkInAt, settings);
    record.status = "Incomplete"; record.state = "checked_in";
  }
};

export const getSettingsHandler = asyncHandler(async (req, res) => send(res, "Attendance settings loaded successfully", await getSettings(ensureOrg(req))));

export const updateSettingsHandler = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const settings = await getSettings(organizationId);
  const editableFields = [
    "timezone", "officeStartTime", "officeEndTime", "graceMinutes", "fullDayMinutes", "halfDayMinutes",
    "breakTrackingEnabled", "overtimeEnabled", "lateMarkEnabled", "earlyExitEnabled", "requireAttendanceApproval",
    "allowPortalCheckIn", "allowManualAttendance", "allowBiometricCsv", "weekendDays", "allowedWorkModes",
  ];
  const oldValues = settings.toObject();
  editableFields.forEach((field) => { if (req.body[field] !== undefined) settings[field] = req.body[field]; });
  if (settings.officeEndTime <= settings.officeStartTime) throw new ApiError(422, "Office end time must be later than office start time");
  if (settings.halfDayMinutes >= settings.fullDayMinutes) throw new ApiError(422, "Half-day minutes must be less than full-day minutes");
  await settings.save();
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.settings_updated", resource: "AttendanceSettings", resourceId: settings._id, metadata: { oldValues, newValues: settings.toObject() }, req });
  send(res, "Attendance settings updated successfully", settings);
});

export const getMyToday = asyncHandler(async (req, res) => {
  const employee = await getEmployee(req); const settings = await getSettings(ensureOrg(req));
  const date = getAttendanceDate(new Date(), settings.timezone);
  const [record, holidays] = await Promise.all([
    Attendance.findOne({ organizationId: ensureOrg(req), employeeId: employee._id, attendanceDate: date }),
    attendanceHolidays(ensureOrg(req), employee.workLocationId, date, date),
  ]);
  const effective = holidays.find((item) => item.type !== "optional");
  const base = record ? serialize(record) : { attendanceDate: date, state: "not_checked_in", status: effective ? "Holiday" : null, checkInAt: null, checkOutAt: null, source: null, channel: null, workMode: null, approvalStatus: null, breaks: [], totalBreakMinutes: 0, totalWorkingMinutes: 0, lateMinutes: 0, earlyExitMinutes: 0, overtimeMinutes: 0 };
  const data = { ...base, canCheckIn: !record && settings.allowPortalCheckIn, canCheckOut: ["checked_in", "working"].includes(record?.state), canStartBreak: settings.breakTrackingEnabled && ["checked_in", "working"].includes(record?.state), canEndBreak: settings.breakTrackingEnabled && ["on_break", "on-break"].includes(record?.state) };
  send(res, "Today's attendance loaded successfully", { ...data, holiday: holidays[0] || null, serverCurrentTime: new Date().toISOString() });
});

export const checkIn = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const employee = await getEmployee(req); const settings = await getSettings(organizationId); const now = new Date();
  if (!settings.allowPortalCheckIn) throw new ApiError(403, "Portal attendance is disabled for this organization");
  const attendanceDate = getAttendanceDate(now, settings.timezone); const leaveSettings = await LeaveSettings.findOne({ organizationId }).lean();
  if (leaveSettings?.blockAttendanceOnApprovedLeave && await LeaveRequest.exists({ organizationId, employeeId: employee._id, status: "approved", fromDate: { $lte: attendanceDate }, toDate: { $gte: attendanceDate }, chargeableDates: attendanceDate })) throw new ApiError(409, "You have approved leave for today. Contact HR to modify or cancel the leave.");
  if (!settings.allowedWorkModes.includes(req.body.workMode)) throw new ApiError(400, "Invalid work mode");
  const lateMinutes = calculateLateMinutes(now, settings); const punctuality = calculatePunctuality(now, settings);
  try {
    const record = await Attendance.create({ organizationId, employeeId: employee._id, attendanceDate, checkInAt: now, state: "checked_in", status: "Incomplete", lateMinutes, isLate: lateMinutes > 0, punctualityStatus: punctuality, workMode: req.body.workMode, checkInNote: req.body.note, device: req.headers["user-agent"], ipAddress: safeIp(req.ip), location: req.body.location || null, source: "portal", channel: req.headers["x-attendance-channel"] === "mobile" ? "mobile" : "web", approvalStatus: settings.requireAttendanceApproval ? "pending" : "not_required" });
    send(res, "Checked in successfully", serialize(record), 201);
  } catch (error) {
    if (error?.code === 11000) throw new ApiError(409, "You are already checked in for today.");
    throw error;
  }
});

export const startBreak = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const employee = await getEmployee(req); const settings = await getSettings(organizationId); const attendanceDate = getAttendanceDate(new Date(), settings.timezone);
  if (!settings.breakTrackingEnabled) throw new ApiError(403, "Break tracking is disabled");
  const record = await Attendance.findOneAndUpdate({ organizationId, employeeId: employee._id, attendanceDate, state: { $in: ["checked_in", "working"] } }, { $push: { breaks: { startedAt: new Date(), note: req.body.note } }, $set: { state: "on_break" } }, { new: true, runValidators: true });
  if (!record) throw new ApiError(409, "A break can only be started while working.");
  send(res, "Break started successfully", serialize(record));
});

export const endBreak = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const employee = await getEmployee(req); const settings = await getSettings(organizationId); const attendanceDate = getAttendanceDate(new Date(), settings.timezone); const now = new Date();
  if (!settings.breakTrackingEnabled) throw new ApiError(403, "Break tracking is disabled");
  const active = await Attendance.findOne({ organizationId, employeeId: employee._id, attendanceDate, state: { $in: ["on_break", "on-break"] }, "breaks.endedAt": null });
  if (!active) throw new ApiError(409, "There is no active break to end.");
  const item = active.breaks.find((entry) => !entry.endedAt); const minutes = durationMinutes(item.startedAt, now);
  const record = await Attendance.findOneAndUpdate({ _id: active._id, organizationId, state: { $in: ["on_break", "on-break"] }, "breaks._id": item._id, "breaks.endedAt": null }, { $set: { state: "checked_in", "breaks.$.endedAt": now, "breaks.$.durationMinutes": minutes }, $inc: { totalBreakMinutes: minutes } }, { new: true, runValidators: true });
  if (!record) throw new ApiError(409, "There is no active break to end.");
  send(res, "Break ended successfully", serialize(record));
});

export const checkOut = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const employee = await getEmployee(req); const settings = await getSettings(organizationId); const attendanceDate = getAttendanceDate(new Date(), settings.timezone); const now = new Date();
  const current = await Attendance.findOne({ organizationId, employeeId: employee._id, attendanceDate });
  if (!current?.checkInAt) throw new ApiError(409, "You must check in before checking out.");
  if (["on_break", "on-break"].includes(current.state)) throw new ApiError(409, "End the active break before checking out.");
  if (current.checkOutAt || current.checkoutAt || ["checked_out", "checked-out"].includes(current.state)) throw new ApiError(409, "You are already checked out for today.");
  const breaks = totalBreakMinutes(current.breaks); const working = calculateWorkingMinutes(current.checkInAt, now, breaks); const lateMinutes = calculateLateMinutes(current.checkInAt, settings); const earlyExitMinutes = calculateEarlyExitMinutes(now, settings); const overtimeMinutes = calculateOvertimeMinutes(now, settings);
  const record = await Attendance.findOneAndUpdate({ _id: current._id, organizationId, state: { $in: ["checked_in", "working"] } }, { $set: { checkOutAt: now, checkOutNote: req.body.note, state: "checked_out", totalBreakMinutes: breaks, totalWorkingMinutes: working, lateMinutes, earlyExitMinutes, overtimeMinutes, isLate: lateMinutes > 0, isEarlyExit: earlyExitMinutes > 0, isOvertime: overtimeMinutes > 0, punctualityStatus: resolvePunctualityStatus({ lateMinutes, earlyExitMinutes }), status: calculateAttendanceStatus(working, settings), source: current.source === "web" ? "portal" : current.source, channel: current.channel || "web" } }, { new: true, runValidators: true });
  if (!record) throw new ApiError(409, "Attendance state changed; please refresh and try again.");
  send(res, "Checked out successfully", serialize(record));
});

const buildOrgFilter = async (req, attendanceDate) => {
  const organizationId = ensureOrg(req); const filter = { organizationId };
  if (attendanceDate) filter.attendanceDate = attendanceDate;
  else if (req.query.startDate || req.query.endDate) filter.attendanceDate = { ...(req.query.startDate && { $gte: req.query.startDate }), ...(req.query.endDate && { $lte: req.query.endDate }) };
  if (req.query.employeeId) {
    const employee = await Employee.findOne({ _id: req.query.employeeId, organizationId }).select("_id"); filter.employeeId = employee?._id || { $in: [] };
  }
  if (req.query.status) filter.status = req.query.status;
  if (req.query.source) filter.source = req.query.source;
  if (req.query.approvalStatus) filter.approvalStatus = req.query.approvalStatus;
  if (req.query.punctualityStatus) filter.punctualityStatus = req.query.punctualityStatus;
  if (req.query.workMode) filter.workMode = req.query.workMode;
  if (req.query.departmentId || req.query.search) {
    const employeeFilter = { organizationId };
    if (req.query.departmentId) employeeFilter.department = req.query.departmentId;
    if (req.query.search) employeeFilter.$or = [{ name: { $regex: req.query.search, $options: "i" } }, { employeeId: { $regex: req.query.search, $options: "i" } }];
    filter.employeeId = { $in: await Employee.find(employeeFilter).distinct("_id") };
  }
  if (req.query.teamId) {
    const team = await Team.findOne({ _id: req.query.teamId, organizationId }).select("members teamLead");
    filter.employeeId = { $in: team ? [...team.members, team.teamLead].filter(Boolean) : [] };
  }
  return filter;
};

export const summary = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const settings = await getSettings(organizationId); const date = req.query.date || getAttendanceDate(new Date(), settings.timezone); const filter = await buildOrgFilter(req, date);
  const employeeFilter = { organizationId, status: "active" };
  if (req.query.departmentId) employeeFilter.department = req.query.departmentId;
  const [totalEmployees, stats] = await Promise.all([Employee.countDocuments(employeeFilter), Attendance.aggregate([{ $match: filter }, { $group: { _id: null, present: { $sum: { $cond: [{ $in: ["$status", ["Present", "Late"]] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ["$status", "Absent"] }, 1, 0] } }, late: { $sum: { $cond: [{ $eq: ["$punctualityStatus", "Late"] }, 1, 0] } }, leave: { $sum: { $cond: [{ $eq: ["$status", "On Leave"] }, 1, 0] } }, remote: { $sum: { $cond: [{ $ne: ["$workMode", "Office"] }, 1, 0] } } } }])]);
  const s = stats[0] || {}; send(res, "Attendance summary loaded successfully", { totalEmployees, presentToday: s.present || 0, absentToday: s.absent || 0, lateToday: s.late || 0, onLeave: s.leave || 0, workingRemotely: s.remote || 0 });
});

export const list = asyncHandler(async (req, res) => {
  const settings = await getSettings(ensureOrg(req)); const filter = await buildOrgFilter(req, req.query.date || getAttendanceDate(new Date(), settings.timezone)); const page = Number(req.query.page || 1); const limit = Number(req.query.limit || DEFAULT_LIMIT);
  const sortMap = { employee: "employeeId", checkIn: "checkInAt", workingHours: "totalWorkingMinutes" }; const sort = { [sortMap[req.query.sortBy] || "checkInAt"]: req.query.sortDirection === "asc" ? 1 : -1 };
  const [records, total] = await Promise.all([populateRecord(Attendance.find(filter).sort(sort).skip((page - 1) * limit).limit(limit)), Attendance.countDocuments(filter)]); const teams = await teamMapFor(ensureOrg(req), records.map((r) => r.employeeId?._id));
  const data = records.map((record) => serialize(record, { employee: record.employeeId ? { id: record.employeeId._id, employeeId: record.employeeId.employeeId, name: record.employeeId.name, department: record.employeeId.department?.departmentName || record.employeeId.department?.name || null, team: teams.get(String(record.employeeId._id)) || null } : null }));
  send(res, "Attendance loaded successfully", data, 200, { pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

export const employeeAttendance = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const employee = await Employee.findOne({ _id: req.params.employeeId, organizationId }).select("_id name employeeId").lean();
  if (!employee) throw new ApiError(404, "Employee not found in your organization");
  const filter = await buildOrgFilter({ ...req, query: { ...req.query, employeeId: String(employee._id) } }); const page = Number(req.query.page || 1); const limit = Number(req.query.limit || DEFAULT_LIMIT);
  const [records, total] = await Promise.all([Attendance.find(filter).sort({ attendanceDate: -1 }).skip((page - 1) * limit).limit(limit), Attendance.countDocuments(filter)]);
  send(res, "Employee attendance loaded successfully", { employee, attendance: records.map((record) => serialize(record)) }, 200, { pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

export const monthlyAttendance = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const [year, month] = req.query.month.split("-").map(Number); const startDate = `${year}-${String(month).padStart(2, "0")}-01`; const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
  const filter = await buildOrgFilter({ ...req, query: { ...req.query, startDate, endDate: addCalendarDays(next, -1) } });
  const rows = await Attendance.aggregate([{ $match: filter }, { $group: { _id: "$employeeId", present: { $sum: { $cond: [{ $eq: ["$status", "Present"] }, 1, 0] } }, halfDays: { $sum: { $cond: [{ $eq: ["$status", "Half Day"] }, 1, 0] } }, shortHours: { $sum: { $cond: [{ $eq: ["$status", "Short Hours"] }, 1, 0] } }, absent: { $sum: { $cond: [{ $eq: ["$status", "Absent"] }, 1, 0] } }, totalWorkingMinutes: { $sum: "$totalWorkingMinutes" }, records: { $sum: 1 } } }, { $sort: { _id: 1 } }]);
  const employees = await Employee.find({ organizationId, _id: { $in: rows.map((row) => row._id) } }).select("name employeeId").lean(); const byId = new Map(employees.map((employee) => [String(employee._id), employee]));
  send(res, "Monthly attendance loaded successfully", rows.map((row) => ({ employee: byId.get(String(row._id)) || null, ...row, _id: undefined })));
});

export const getById = asyncHandler(async (req, res) => {
  const record = await populateRecord(Attendance.findOne({ _id: req.params.id, organizationId: ensureOrg(req) }).populate("updatedBy", "name email"));
  if (!record) throw new ApiError(404, "Attendance record not found");
  const activity = await AuditLog.find({ organizationId: ensureOrg(req), $or: [{ resource: "Attendance", resourceId: record._id }, { "metadata.attendanceId": record._id }] }).select("action metadata user createdAt").populate("user", "name email").sort({ createdAt: -1 }).lean();
  send(res, "Attendance details loaded successfully", serialize(record, { maskedIpAddress: safeIp(record.ipAddress), activity }));
});

export const update = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const record = await Attendance.findOne({ _id: req.params.id, organizationId });
  if (!record) throw new ApiError(404, "Attendance record not found");
  const employee = await Employee.findOne({
    organizationId,
    $or: [{ officialEmail: req.user.email }, { personalEmail: req.user.email }],
  }).select("_id");
  const isOwnAttendance = employee && String(employee._id) === String(record.employeeId);

  // Employees must never be able to make their own attendance effective through
  // the general edit endpoint. Their proposed values stay isolated in a pending
  // correction until a user with the approval permission reviews the request.
  if (isOwnAttendance) {
    if (!hasPermission(req, "attendance.request_correction")) {
      throw new ApiError(403, "You do not have permission to request an attendance correction");
    }
    const requestedValues = {};
    ["checkInAt", "checkOutAt", "workMode", "notes", "totalBreakMinutes"].forEach((key) => {
      if (req.body[key] !== undefined) requestedValues[key] = req.body[key];
    });
    if (!Object.keys(requestedValues).length) throw new ApiError(422, "At least one attendance value must be changed");
    if (requestedValues.checkInAt && requestedValues.checkOutAt && new Date(requestedValues.checkOutAt) < new Date(requestedValues.checkInAt)) {
      throw new ApiError(422, "Checkout cannot be before check-in");
    }
    try {
      const request = await AttendanceCorrection.create({
        organizationId,
        requestCode: correctionCode(),
        employeeId: employee._id,
        attendanceRecordId: record._id,
        attendanceDate: record.attendanceDate,
        requestType: "Other",
        currentValues: {
          checkInAt: record.checkInAt, checkOutAt: record.checkOutAt, workMode: record.workMode,
          totalBreakMinutes: record.totalBreakMinutes, notes: record.notes,
        },
        requestedValues,
        reason: req.body.manualUpdateReason,
      });
      await logAudit({ userId: req.user._id, organizationId, action: "attendance.correction_requested", resource: "AttendanceCorrection", resourceId: request._id, metadata: { attendanceId: record._id }, req });
      return send(res, "Attendance correction submitted and is waiting for approval", request, 202);
    } catch (error) {
      if (error?.code === 11000) throw new ApiError(409, "A pending correction request already exists.");
      throw error;
    }
  }

  if (!hasPermission(req, "attendance.edit")) throw new ApiError(403, "Forbidden: insufficient permissions");
  ["checkInAt", "checkOutAt", "workMode", "notes", "totalBreakMinutes"].forEach((key) => { if (req.body[key] !== undefined) record[key] = req.body[key]; });
  if (record.checkInAt && record.checkOutAt && new Date(record.checkOutAt) < new Date(record.checkInAt)) throw new ApiError(422, "Checkout cannot be before check-in");
  record.manualUpdateReason = req.body.manualUpdateReason; record.isManualUpdate = true; record.updatedBy = req.user._id; record.source = "manual"; recalculate(record, await getSettings(organizationId)); await record.save();
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.manual_update", resource: "Attendance", resourceId: record._id, metadata: { reason: req.body.manualUpdateReason }, req });
  send(res, "Attendance updated successfully", serialize(record));
});

export const myHistory = asyncHandler(async (req, res) => {
  const employee = await getEmployee(req); const [year, month] = req.query.month.split("-").map(Number); const prefix = `${year}-${String(month).padStart(2, "0")}`; const nextPrefix = month === 12 ? `${year + 1}-01` : `${year}-${String(month + 1).padStart(2, "0")}`; const page = Number(req.query.page || 1); const limit = Number(req.query.limit || 100); const filter = { organizationId: ensureOrg(req), employeeId: employee._id, attendanceDate: { $regex: `^${prefix}` } };
  const [all, history, total, holidays] = await Promise.all([Attendance.find(filter).sort({ attendanceDate: 1 }).lean(), Attendance.find(filter).sort({ attendanceDate: -1 }).skip((page - 1) * limit).limit(limit), Attendance.countDocuments(filter), attendanceHolidays(ensureOrg(req), employee.workLocationId, `${prefix}-01`, addCalendarDays(`${nextPrefix}-01`, -1))]);
  const present = all.filter((r) => ["Present", "Late"].includes(r.status)); const working = all.reduce((sum, r) => sum + Number(r.totalWorkingMinutes || 0), 0); const recordsByDate = new Map(all.map((r) => [r.attendanceDate, r]));
  const calendar = all.map((r) => ({ date: r.attendanceDate, status: r.status, holiday: holidays.find((h) => h.date === r.attendanceDate) || null }));
  holidays.filter((h) => !recordsByDate.has(h.date)).forEach((holiday) => calendar.push({ date: holiday.date, status: holiday.type === "optional" ? "Not Checked In" : "Holiday", holiday }));
  calendar.sort((a, b) => a.date.localeCompare(b.date));
  send(res, "Attendance history loaded successfully", { history: history.map((r) => serialize(r, { holiday: holidays.find((h) => h.date === r.attendanceDate) || null })), calendar, summary: { presentDays: present.length, absentDays: all.filter((r) => r.status === "Absent").length, leaveDays: all.filter((r) => r.status === "On Leave").length, lateCount: all.filter((r) => r.punctualityStatus === "Late").length, totalWorkingMinutes: working, averageWorkingMinutes: present.length ? Math.round(working / present.length) : 0 } }, 200, { pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

const correctionCode = () => `ACR-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
const correctionPopulate = (query) => query.populate("employeeId", "name employeeId officialEmail").populate("attendanceRecordId").populate("reviewerId", "name email");

export const listCorrections = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const scope = req.query.scope || "mine"; const filter = { organizationId };
  if (scope === "mine") filter.employeeId = (await getEmployee(req))._id;
  else {
    if (!hasPermission(req, "attendance.approve_correction")) throw new ApiError(403, "Forbidden: insufficient permissions");
    filter.status = scope === "pending" ? "Pending" : { $in: ["Approved", "Rejected", "Cancelled"] };
  }
  if (req.query.status) filter.status = req.query.status;
  if (req.query.search) {
    const ids = await Employee.find({ organizationId, $or: [{ name: { $regex: req.query.search, $options: "i" } }, { employeeId: { $regex: req.query.search, $options: "i" } }] }).distinct("_id");
    filter.$or = [{ requestCode: { $regex: req.query.search, $options: "i" } }, { employeeId: { $in: ids } }];
  }
  const page = Number(req.query.page || 1); const limit = Number(req.query.limit || DEFAULT_LIMIT);
  const [items, total] = await Promise.all([correctionPopulate(AttendanceCorrection.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit)), AttendanceCorrection.countDocuments(filter)]);
  send(res, "Correction requests loaded successfully", items, 200, { pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

const timeOnDate = (date, time, timezone) => {
  if (!time) return null;
  // Derive the UTC offset at local noon, then construct the requested organization-local time.
  const noon = new Date(`${date}T12:00:00Z`); const local = getZonedParts(noon, timezone);
  const represented = Date.UTC(Number(local.year), Number(local.month) - 1, Number(local.day), Number(local.hour), Number(local.minute));
  const offset = represented - noon.getTime(); const [hour, minute] = time.split(":").map(Number);
  return new Date(Date.UTC(...date.split("-").map((v, i) => i === 1 ? Number(v) - 1 : Number(v)), hour, minute) - offset);
};

export const createCorrection = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const employee = await getEmployee(req); const settings = await getSettings(organizationId); const today = getAttendanceDate(new Date(), settings.timezone);
  if (!settings.allowCorrectionRequests) throw new ApiError(403, "Attendance correction requests are disabled");
  if (req.body.attendanceDate > today) throw new ApiError(422, "Attendance date cannot be in the future");
  const attendance = await Attendance.findOne({ organizationId, employeeId: employee._id, attendanceDate: req.body.attendanceDate });
  const requestedValues = { checkInAt: timeOnDate(req.body.attendanceDate, req.body.requestedCheckIn, settings.timezone), checkOutAt: timeOnDate(req.body.attendanceDate, req.body.requestedCheckOut, settings.timezone), workMode: req.body.requestedWorkMode, totalBreakMinutes: req.body.requestedBreakMinutes, notes: req.body.requestedNotes };
  Object.keys(requestedValues).forEach((key) => requestedValues[key] == null && delete requestedValues[key]);
  try {
    const request = await AttendanceCorrection.create({ organizationId, requestCode: correctionCode(), employeeId: employee._id, attendanceRecordId: attendance?._id, attendanceDate: req.body.attendanceDate, requestType: req.body.type, currentValues: attendance ? { checkInAt: attendance.checkInAt, checkOutAt: attendance.checkOutAt, workMode: attendance.workMode, totalBreakMinutes: attendance.totalBreakMinutes, notes: attendance.notes } : {}, requestedValues, reason: req.body.reason, attachment: req.body.attachmentId ? { id: req.body.attachmentId } : null });
    send(res, "Correction request created successfully", request, 201);
  } catch (error) {
    if (error?.code === 11000) throw new ApiError(409, "A pending correction request already exists.");
    throw error;
  }
});

export const getCorrection = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const request = await correctionPopulate(AttendanceCorrection.findOne({ _id: req.params.id, organizationId }));
  if (!request) throw new ApiError(404, "Correction request not found");
  if (!hasPermission(req, "attendance.approve_correction")) {
    const employee = await getEmployee(req); if (String(request.employeeId?._id) !== String(employee._id)) throw new ApiError(403, "Forbidden");
  }
  send(res, "Correction request loaded successfully", request);
});

export const approveCorrection = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const request = await AttendanceCorrection.findOneAndUpdate({ _id: req.params.id, organizationId, status: "Pending" }, { $set: { status: "Approved", reviewerId: req.user._id, reviewerComment: req.body.comment, reviewedAt: new Date() } }, { new: true });
  if (!request) throw new ApiError(409, "This correction request has already been reviewed.");
  let attendance = request.attendanceRecordId ? await Attendance.findOne({ _id: request.attendanceRecordId, organizationId, employeeId: request.employeeId }) : null;
  if (!attendance) attendance = new Attendance({ organizationId, employeeId: request.employeeId, attendanceDate: request.attendanceDate });
  Object.entries(request.requestedValues?.toObject?.() || request.requestedValues || {}).forEach(([key, value]) => { if (value != null) attendance[key] = value; });
  attendance.isManualUpdate = true; attendance.updatedBy = req.user._id; attendance.manualUpdateReason = request.reason; attendance.source = "manual"; attendance.channel = "system"; recalculate(attendance, await getSettings(organizationId));
  try { await attendance.save(); } catch (error) { await AttendanceCorrection.updateOne({ _id: request._id, status: "Approved" }, { $set: { status: "Pending" }, $unset: { reviewerId: 1, reviewerComment: 1, reviewedAt: 1 } }); throw error; }
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.correction_approved", resource: "AttendanceCorrection", resourceId: request._id, metadata: { attendanceId: attendance._id }, req });
  send(res, "Correction request approved successfully", { request, attendance: serialize(attendance) });
});

export const rejectCorrection = asyncHandler(async (req, res) => {
  const request = await AttendanceCorrection.findOneAndUpdate({ _id: req.params.id, organizationId: ensureOrg(req), status: "Pending" }, { $set: { status: "Rejected", reviewerId: req.user._id, reviewerComment: req.body.comment, reviewedAt: new Date() } }, { new: true });
  if (!request) throw new ApiError(409, "This correction request has already been reviewed.");
  await logAudit({ userId: req.user._id, organizationId: ensureOrg(req), action: "attendance.correction_rejected", resource: "AttendanceCorrection", resourceId: request._id, metadata: { comment: req.body.comment }, req }); send(res, "Correction request rejected successfully", request);
});

export const cancelCorrection = asyncHandler(async (req, res) => {
  const employee = await getEmployee(req); const request = await AttendanceCorrection.findOneAndUpdate({ _id: req.params.id, organizationId: ensureOrg(req), employeeId: employee._id, status: "Pending" }, { $set: { status: "Cancelled", cancelledAt: new Date() } }, { new: true });
  if (!request) throw new ApiError(409, "Only your pending correction request can be cancelled."); send(res, "Correction request cancelled successfully", request);
});

const assertValidDate = (value) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "") || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) throw new ApiError(422, "Invalid attendance date");
};
const applyManualValues = (record, payload, settings, userId) => {
  ["status", "checkInAt", "checkOutAt", "workMode", "notes"].forEach((key) => { if (payload[key] !== undefined) record[key] = payload[key]; });
  const range = validateAttendanceTimeRange(record.checkInAt, record.checkOutAt); if (!range.valid) throw new ApiError(422, range.message);
  if (payload.remarks !== undefined) record.notes = payload.remarks;
  record.isManualUpdate = true; record.manualUpdateReason = payload.manualUpdateReason; record.updatedBy = userId; record.source = "manual"; record.channel = "system";
  record.approvalStatus = settings.requireAttendanceApproval ? "pending" : "not_required";
  if (record.checkInAt) recalculate(record, settings); else record.state = "not_checked_in";
};

export const createManualAttendance = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const settings = await getSettings(organizationId);
  if (!settings.allowManualAttendance) throw new ApiError(403, "Manual attendance is disabled"); assertValidDate(req.body.attendanceDate);
  if (req.body.attendanceDate > getAttendanceDate(new Date(), settings.timezone)) throw new ApiError(422, "Future attendance is not allowed");
  const employee = await Employee.findOne({ _id: req.body.employeeId, organizationId }).select("_id"); if (!employee) throw new ApiError(404, "Employee not found in your organization");
  const record = new Attendance({ organizationId, employeeId: employee._id, attendanceDate: req.body.attendanceDate }); applyManualValues(record, req.body, settings, req.user._id);
  try { await record.save(); } catch (error) { if (error?.code === 11000) throw new ApiError(409, "Attendance already exists; use the manual update endpoint"); throw error; }
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.manual_create", resource: "Attendance", resourceId: record._id, metadata: { newValues: serialize(record), reason: req.body.manualUpdateReason }, req });
  send(res, "Manual attendance created successfully", serialize(record), 201);
});

export const updateManualAttendance = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const record = await Attendance.findOne({ _id: req.params.id, organizationId }); if (!record) throw new ApiError(404, "Attendance record not found");
  const oldValues = serialize(record); applyManualValues(record, req.body, await getSettings(organizationId), req.user._id); await record.save();
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.manual_update", resource: "Attendance", resourceId: record._id, metadata: { oldValues, newValues: serialize(record), reason: req.body.manualUpdateReason }, req });
  send(res, "Attendance updated successfully", serialize(record));
});

export const approveAttendance = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const record = await Attendance.findOne({ _id: req.params.id, organizationId }); if (!record) throw new ApiError(404, "Attendance record not found");
  const employee = await getEmployee(req).catch(() => null); if (employee && String(employee._id) === String(record.employeeId) && !req.user.role?.isSystem) throw new ApiError(403, "You cannot approve your own attendance");
  record.approvalStatus = "approved"; record.approvedBy = req.user._id; record.approvedAt = new Date(); record.rejectionReason = null; await record.save();
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.approved", resource: "Attendance", resourceId: record._id, req }); send(res, "Attendance approved successfully", serialize(record));
});
export const rejectAttendance = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const record = await Attendance.findOne({ _id: req.params.id, organizationId }); if (!record) throw new ApiError(404, "Attendance record not found");
  const employee = await getEmployee(req).catch(() => null); if (employee && String(employee._id) === String(record.employeeId) && !req.user.role?.isSystem) throw new ApiError(403, "You cannot reject your own attendance");
  record.approvalStatus = "rejected"; record.approvedBy = null; record.approvedAt = null; record.rejectionReason = req.body.rejectionReason; await record.save();
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.rejected", resource: "Attendance", resourceId: record._id, metadata: { reason: req.body.rejectionReason }, req }); send(res, "Attendance rejected successfully", serialize(record));
});

const previewPayload = async (req, settings) => {
  const text = req.file?.buffer?.toString("utf8") ?? req.body.csv; let rows; try { rows = parseAttendanceCsv(text); } catch (error) { throw new ApiError(422, error.message); }
  if (!rows.length) throw new ApiError(422, "CSV contains no attendance rows");
  return validateImportRows({ organizationId: ensureOrg(req), rows, timezone: settings.timezone });
};
export const previewBiometricImport = asyncHandler(async (req, res) => {
  const settings = await getSettings(ensureOrg(req)); if (!settings.allowBiometricCsv) throw new ApiError(403, "Biometric CSV import is disabled"); const rows = await previewPayload(req, settings);
  send(res, "Biometric CSV preview generated", { rows, summary: { totalRows: rows.length, validRows: rows.filter((r) => r.status === "valid").length, invalidRows: rows.filter((r) => r.status === "invalid").length, conflictRows: rows.filter((r) => r.status === "conflict").length } });
});
export const importBiometricAttendance = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const settings = await getSettings(organizationId); if (!settings.allowBiometricCsv) throw new ApiError(403, "Biometric CSV import is disabled");
  const rows = await previewPayload(req, settings); const conflictAction = req.body.conflictAction || "skip"; if (conflictAction === "replace" && !hasPermission(req, "attendance.biometric.replace")) throw new ApiError(403, "Replace permission is required");
  const duplicateRows = rows.filter((r) => r.errors.includes("Duplicate row in CSV")).length; const batch = await AttendanceImportBatch.create({ organizationId, fileName: req.file?.originalname || req.body.fileName || "attendance.csv", uploadedBy: req.user._id, totalRows: rows.length, validRows: rows.filter((r) => r.status === "valid").length, invalidRows: rows.filter((r) => r.status === "invalid").length, duplicateRows, conflictRows: rows.filter((r) => r.status === "conflict").length, status: "processing", conflictAction });
  let importedRows = 0; const errors = [];
  for (const row of rows) {
    if (row.status === "invalid" || (row.status === "conflict" && conflictAction === "skip")) continue;
    const values = { organizationId, employeeId: row.employeeId, attendanceDate: row.date, checkInAt: row.checkInAt, checkOutAt: row.checkOutAt, source: "biometric_csv", channel: "biometric", importBatchId: batch._id, approvalStatus: settings.requireAttendanceApproval ? "pending" : "not_required" };
    const record = row.status === "conflict" ? await Attendance.findOne({ _id: row.existing.id, organizationId }) : new Attendance(values); if (!record) { errors.push({ rowNumber: row.rowNumber, error: "Conflict record no longer exists" }); continue; }
    Object.assign(record, values); recalculate(record, settings); try { await record.save(); importedRows += 1; } catch (error) { errors.push({ rowNumber: row.rowNumber, error: error.message }); }
  }
  batch.importedRows = importedRows; batch.errorSummary = errors.slice(0, 100); batch.status = errors.length ? "completed_with_errors" : "completed"; await batch.save();
  await logAudit({ userId: req.user._id, organizationId, action: "attendance.biometric_import", resource: "AttendanceImportBatch", resourceId: batch._id, metadata: { importedRows, conflictAction }, req }); send(res, "Biometric attendance import completed", batch, 201);
});
export const listBiometricImports = asyncHandler(async (req, res) => {
  const organizationId = ensureOrg(req); const page = Number(req.query.page || 1); const limit = Number(req.query.limit || 20); const [items, total] = await Promise.all([AttendanceImportBatch.find({ organizationId }).sort({ uploadedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(), AttendanceImportBatch.countDocuments({ organizationId })]);
  send(res, "Biometric imports loaded", items, 200, { pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

const csvCell = (value) => {
  let text = value == null ? "" : String(value); if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
};
export const exportAttendance = asyncHandler(async (req, res) => {
  const filter = await buildOrgFilter(req, req.query.date); const records = await populateRecord(Attendance.find(filter).sort({ attendanceDate: -1 })); const teams = await teamMapFor(ensureOrg(req), records.map((r) => r.employeeId?._id));
  const header = ["Employee", "Employee ID", "Department", "Team", "Date", "Check-in", "Checkout", "Break minutes", "Working minutes", "Work mode", "Status", "Punctuality"];
  res.setHeader("Content-Type", "text/csv; charset=utf-8"); res.setHeader("Content-Disposition", `attachment; filename="attendance-${getAttendanceDate(new Date(), "UTC")}.csv"`); res.write(`${header.map(csvCell).join(",")}\n`);
  records.forEach((r) => res.write(`${[r.employeeId?.name, r.employeeId?.employeeId, r.employeeId?.department?.departmentName || r.employeeId?.department?.name, teams.get(String(r.employeeId?._id)), r.attendanceDate, r.checkInAt?.toISOString(), r.checkOutAt?.toISOString(), r.totalBreakMinutes, r.totalWorkingMinutes, r.workMode, r.status, r.punctualityStatus].map(csvCell).join(",")}\n`)); res.end();
});
