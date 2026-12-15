import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import { Employee } from "../models/employee.model.js";

const duplicatesFor = (field) => Employee.aggregate([
  { $match: { [field]: { $nin: [null, ""] } } },
  { $group: { _id: { organizationId: "$organizationId", value: `$${field}` }, count: { $sum: 1 }, employeeIds: { $push: "$_id" } } },
  { $match: { count: { $gt: 1 } } },
]);

const run = async () => {
  await connectDatabase();
  try {
    const [officialEmailConflicts, employeeIdConflicts, legacySalaryRecords] = await Promise.all([
      duplicatesFor("officialEmail"),
      duplicatesFor("employeeId"),
      Employee.collection.find({ $or: [{ salary: { $gt: 0 } }, { salaryStructure: { $exists: true, $nin: [null, ""] } }] }, { projection: { organizationId: 1, employeeId: 1, salary: 1, salaryStructure: 1 } }).toArray(),
    ]);
    console.log(JSON.stringify({ generatedAt: new Date().toISOString(), officialEmailConflicts, employeeIdConflicts, legacySalaryRecords }, null, 2));
    if (officialEmailConflicts.length || employeeIdConflicts.length) {
      console.error("Conflicts found. Resolve them before creating Employee unique indexes.");
      process.exitCode = 2;
      return;
    }
    const results = await Promise.all([
      Employee.collection.updateMany({ payrollEligible: { $exists: false } }, { $set: { payrollEligible: false } }),
      Employee.collection.updateMany({ salaryStatus: { $exists: false } }, { $set: { salaryStatus: "not_assigned" } }),
      Employee.collection.updateMany({ currentSalaryStructureId: { $exists: false } }, { $set: { currentSalaryStructureId: null } }),
    ]);
    console.log(`Initialized ${results.reduce((sum, result) => sum + result.modifiedCount, 0)} missing payroll-status values.`);
    console.log("Legacy salary fields were reported and intentionally left untouched in MongoDB.");
  } finally { await mongoose.disconnect(); }
};

run().catch((error) => { console.error("Employee migration audit failed:", error.message); process.exitCode = 1; });
