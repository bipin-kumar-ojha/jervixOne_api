import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import { Attendance } from "../models/attendance.model.js";

const run = async () => {
  await connectDatabase(); const collection = Attendance.collection;
  const duplicates = await collection.aggregate([
    { $group: { _id: { organizationId: "$organizationId", employeeId: "$employeeId", attendanceDate: "$attendanceDate" }, count: { $sum: 1 }, ids: { $push: "$_id" } } },
    { $match: { count: { $gt: 1 } } },
  ]).toArray();
  if (duplicates.length) {
    console.error(JSON.stringify({ message: "Duplicate attendance records found. Resolve these records manually; nothing was changed.", duplicates }, null, 2));
    process.exitCode = 2; return;
  }
  const result = await collection.updateMany({}, [{ $set: {
    checkOutAt: { $ifNull: ["$checkOutAt", "$checkoutAt"] }, checkOutNote: { $ifNull: ["$checkOutNote", "$checkoutNote"] },
    source: { $cond: [{ $eq: ["$source", "web"] }, "portal", { $ifNull: ["$source", "portal"] }] }, channel: { $cond: [{ $eq: ["$source", "web"] }, "web", { $ifNull: ["$channel", "web"] }] },
    lateMinutes: { $ifNull: ["$lateMinutes", 0] }, earlyExitMinutes: { $ifNull: ["$earlyExitMinutes", 0] }, overtimeMinutes: { $ifNull: ["$overtimeMinutes", 0] },
    isLate: { $ifNull: ["$isLate", false] }, isEarlyExit: { $ifNull: ["$isEarlyExit", false] }, isOvertime: { $ifNull: ["$isOvertime", false] }, approvalStatus: { $ifNull: ["$approvalStatus", "not_required"] },
  } }]);
  await collection.createIndex({ organizationId: 1, employeeId: 1, attendanceDate: 1 }, { unique: true, name: "organizationId_1_employeeId_1_attendanceDate_1" });
  console.log(`Attendance Phase 1 migration complete. Matched ${result.matchedCount}; modified ${result.modifiedCount}. Legacy fields were retained.`);
};
try { await run(); } finally { await mongoose.disconnect(); }
