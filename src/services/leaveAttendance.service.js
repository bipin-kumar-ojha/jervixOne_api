import { Attendance } from "../models/attendance.model.js"; import { ApiError } from "../utils/ApiError.js";
export const integrateApprovedLeave = async ({ request, session }) => {
  const ids = [];
  for (const attendanceDate of request.chargeableDates) {
    const existing = await Attendance.findOne({ organizationId: request.organizationId, employeeId: request.employeeId, attendanceDate }, null, session ? { session } : {});
    if (existing && String(existing.leaveRequestId || "") !== String(request._id)) throw new ApiError(409, `Attendance conflict found for ${attendanceDate}`);
    const status = request.durationType === "full_day" ? "Leave" : "Half Day";
    const attendance = existing || new Attendance({ organizationId: request.organizationId, employeeId: request.employeeId, attendanceDate });
    Object.assign(attendance, { checkInAt: null, checkOutAt: null, state: "not_checked_in", status, source: "system", channel: "system", leaveRequestId: request._id, leaveTypeId: request.leaveTypeId, leaveSession: request.durationType === "full_day" ? null : request.durationType, totalWorkingMinutes: 0, totalBreakMinutes: 0, approvalStatus: "approved" });
    await attendance.save(session ? { session } : {}); ids.push(attendance._id);
  }
  return ids;
};
export const removeIntegratedLeave = ({ organizationId, leaveRequestId, session }) => Attendance.deleteMany({ organizationId, leaveRequestId, source: "system" }, session ? { session } : {});
