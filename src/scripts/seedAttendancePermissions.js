import mongoose from "mongoose";
import dotenv from "dotenv";
import { Permission } from "../models/permission.model.js";
import { Role } from "../models/role.model.js";
import { PERMISSIONS } from "../constants/permissions.js";

dotenv.config();
await mongoose.connect(process.env.MONGODB_URI);
const definitions = [
  [PERMISSIONS.ATTENDANCE_VIEW, "View organization attendance"],
  [PERMISSIONS.ATTENDANCE_VIEW_OWN, "View own attendance"],
  [PERMISSIONS.ATTENDANCE_CHECKIN, "Check in"],
  [PERMISSIONS.ATTENDANCE_CHECKOUT, "Check out"],
  [PERMISSIONS.ATTENDANCE_BREAK, "Track breaks"],
  [PERMISSIONS.ATTENDANCE_EDIT, "Manually edit attendance"],
  [PERMISSIONS.ATTENDANCE_EXPORT, "Export attendance"],
  [PERMISSIONS.ATTENDANCE_REQUEST_CORRECTION, "Request attendance corrections"],
  [PERMISSIONS.ATTENDANCE_APPROVE_CORRECTION, "Review attendance corrections"],
  [PERMISSIONS.ATTENDANCE_MANUAL_CREATE, "Create manual attendance"],
  [PERMISSIONS.ATTENDANCE_MANUAL_UPDATE, "Update manual attendance"],
  [PERMISSIONS.ATTENDANCE_APPROVE, "Approve attendance"],
  [PERMISSIONS.ATTENDANCE_REJECT, "Reject attendance"],
  [PERMISSIONS.ATTENDANCE_BIOMETRIC_IMPORT, "Import biometric attendance CSV"],
  [PERMISSIONS.ATTENDANCE_BIOMETRIC_REPLACE, "Replace attendance conflicts during biometric import"],
  [PERMISSIONS.ATTENDANCE_SETTINGS_VIEW, "View attendance settings"],
  [PERMISSIONS.ATTENDANCE_SETTINGS_UPDATE, "Update attendance settings"],
];
for (const [key, description] of definitions) {
  await Permission.updateOne({ key, organizationId: null }, { $setOnInsert: { key, module: "attendance", description, organizationId: null } }, { upsert: true });
}
const allAttendancePermissions = definitions.map(([key]) => key);
const employeePermissions = [PERMISSIONS.ATTENDANCE_VIEW_OWN, PERMISSIONS.ATTENDANCE_CHECKIN, PERMISSIONS.ATTENDANCE_CHECKOUT, PERMISSIONS.ATTENDANCE_BREAK, PERMISSIONS.ATTENDANCE_REQUEST_CORRECTION, PERMISSIONS.ATTENDANCE_SETTINGS_VIEW];
await Promise.all([
  Role.updateMany({ name: { $in: ["Admin", "HR"] } }, { $addToSet: { permissions: { $each: allAttendancePermissions } } }),
  Role.updateMany({ name: "Employee" }, { $addToSet: { permissions: { $each: employeePermissions } } }),
  Role.updateMany({ name: "Manager" }, { $addToSet: { permissions: { $each: [PERMISSIONS.ATTENDANCE_VIEW, PERMISSIONS.ATTENDANCE_APPROVE, PERMISSIONS.ATTENDANCE_REJECT, PERMISSIONS.ATTENDANCE_SETTINGS_VIEW] } } }),
]);
await mongoose.disconnect();
console.log("Attendance permissions and default role grants seeded");
