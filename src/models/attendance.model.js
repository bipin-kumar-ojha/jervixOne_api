import mongoose from "mongoose";

export const ATTENDANCE_SOURCES = ["portal", "manual", "biometric_csv", "system"];
export const ATTENDANCE_CHANNELS = ["web", "mobile", "system", "biometric"];
export const ATTENDANCE_STATES = ["not_checked_in", "checked_in", "on_break", "checked_out"];
export const ATTENDANCE_STATUSES = ["Present", "Half Day", "Short Hours", "Absent", "Leave", "Holiday", "Weekend", "Incomplete"];
export const PUNCTUALITY_STATUSES = ["On Time", "Late", "Early", "Not Applicable"];
export const APPROVAL_STATUSES = ["pending", "approved", "rejected", "not_required"];
export const WORK_MODES = ["Work From Home", "Office", "Hybrid", "Field"];
const LEGACY_STATES = ["not-checked-in", "working", "on-break", "checked-out"];
const LEGACY_STATUSES = ["Late", "On Leave", "Weekly Off", "Missing Checkout"];
const LEGACY_WORK_MODES = ["Remote", "Client Location"];
const LEGACY_SOURCES = ["web", "mobile", "correction"];

const breakSchema = new mongoose.Schema({
  startedAt: { type: Date, required: true }, endedAt: { type: Date, default: null },
  durationMinutes: { type: Number, default: 0, min: 0 }, note: { type: String, trim: true, maxlength: 500 },
}, { timestamps: true });

const attendanceSchema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true },
  employeeId: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", required: true },
  attendanceDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  checkInAt: { type: Date, default: null }, checkOutAt: { type: Date, default: null },
  // Legacy fields remain readable until the one-time migration has run.
  checkoutAt: { type: Date, default: undefined }, checkoutNote: { type: String, default: undefined },
  state: { type: String, enum: [...ATTENDANCE_STATES, ...LEGACY_STATES], default: "not_checked_in" },
  status: { type: String, enum: [...ATTENDANCE_STATUSES, ...LEGACY_STATUSES], default: "Incomplete" },
  punctualityStatus: { type: String, enum: PUNCTUALITY_STATUSES, default: "Not Applicable" },
  workMode: { type: String, enum: [...WORK_MODES, ...LEGACY_WORK_MODES], default: "Office" }, breaks: { type: [breakSchema], default: [] },
  totalBreakMinutes: { type: Number, default: 0, min: 0 }, totalWorkingMinutes: { type: Number, default: 0, min: 0 },
  lateMinutes: { type: Number, default: 0, min: 0 }, earlyExitMinutes: { type: Number, default: 0, min: 0 }, overtimeMinutes: { type: Number, default: 0, min: 0 },
  isLate: { type: Boolean, default: false }, isEarlyExit: { type: Boolean, default: false }, isOvertime: { type: Boolean, default: false },
  notes: { type: String, trim: true, maxlength: 2000 }, checkInNote: { type: String, trim: true, maxlength: 500 }, checkOutNote: { type: String, trim: true, maxlength: 2000 },
  device: { type: String, trim: true, maxlength: 500 }, ipAddress: { type: String, trim: true }, location: { type: Object, default: null },
  isManualUpdate: { type: Boolean, default: false }, updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  manualUpdateReason: { type: String, trim: true, maxlength: 1000, default: null }, source: { type: String, enum: [...ATTENDANCE_SOURCES, ...LEGACY_SOURCES], default: "portal" },
  channel: { type: String, enum: ATTENDANCE_CHANNELS, default: "web" }, approvalStatus: { type: String, enum: APPROVAL_STATUSES, default: "not_required" },
  approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, approvedAt: { type: Date, default: null }, rejectionReason: { type: String, trim: true, maxlength: 1000, default: null },
  importBatchId: { type: mongoose.Schema.Types.ObjectId, ref: "AttendanceImportBatch", default: null },
  leaveRequestId: { type: mongoose.Schema.Types.ObjectId, ref: "LeaveRequest", default: null }, leaveTypeId: { type: mongoose.Schema.Types.ObjectId, ref: "LeaveType", default: null }, leaveSession: { type: String, enum: ["first_half", "second_half", null], default: null },
}, { timestamps: true, optimisticConcurrency: true });

attendanceSchema.index({ organizationId: 1, employeeId: 1, attendanceDate: 1 }, { unique: true });
attendanceSchema.index({ organizationId: 1, attendanceDate: 1 });
attendanceSchema.index({ organizationId: 1, employeeId: 1, attendanceDate: -1 });
attendanceSchema.index({ organizationId: 1, status: 1, attendanceDate: -1 });
attendanceSchema.index({ organizationId: 1, source: 1, attendanceDate: -1 });
attendanceSchema.index({ organizationId: 1, approvalStatus: 1, attendanceDate: -1 });
attendanceSchema.index({ organizationId: 1, leaveRequestId: 1 });

attendanceSchema.post("init", (doc) => {
  const raw = doc.toObject({ getters: false, virtuals: false });
  if (!doc.checkOutAt && raw.checkoutAt) doc.checkOutAt = raw.checkoutAt;
  if (!doc.checkOutNote && raw.checkoutNote) doc.checkOutNote = raw.checkoutNote;
});

export const Attendance = mongoose.model("Attendance", attendanceSchema);
