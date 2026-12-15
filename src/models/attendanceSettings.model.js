import mongoose from "mongoose";
import { WORK_MODES } from "./attendance.model.js";

const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, unique: true },
  timezone: { type: String, default: "Asia/Kolkata" }, officeStartTime: { type: String, default: "09:30", match: /^([01]\d|2[0-3]):[0-5]\d$/ },
  officeEndTime: { type: String, default: "18:30", match: /^([01]\d|2[0-3]):[0-5]\d$/ }, graceMinutes: { type: Number, default: null, min: 0 },
  fullDayMinutes: { type: Number, default: null, min: 1 }, halfDayMinutes: { type: Number, default: null, min: 1 },
  gracePeriodMinutes: { type: Number, default: 10, min: 0 }, fullDayRequiredMinutes: { type: Number, default: 480, min: 1 }, halfDayMinimumMinutes: { type: Number, default: 240, min: 1 },
  breakTrackingEnabled: { type: Boolean, default: true }, overtimeEnabled: { type: Boolean, default: true }, lateMarkEnabled: { type: Boolean, default: true }, earlyExitEnabled: { type: Boolean, default: true },
  requireAttendanceApproval: { type: Boolean, default: false }, allowPortalCheckIn: { type: Boolean, default: true }, allowManualAttendance: { type: Boolean, default: true }, allowBiometricCsv: { type: Boolean, default: true },
  weekendDays: { type: [String], default: undefined }, weeklyOffs: { type: [String], default: ["Saturday", "Sunday"] }, workingDays: { type: [String], default: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"] }, allowedWorkModes: { type: [String], enum: [...WORK_MODES, "Remote", "Client Location"], default: WORK_MODES }, maximumBreakMinutes: { type: Number, default: 60, min: 0 },
  allowCorrectionRequests: { type: Boolean, default: true }, missingCheckoutPolicy: { type: String, default: "mark-missing" }, autoMarkAbsent: { type: Boolean, default: false },
}, { timestamps: true });

export const AttendanceSettings = mongoose.model("AttendanceSettings", schema);
