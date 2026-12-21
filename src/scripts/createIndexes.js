import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";

import "../models/activationCode.model.js";
import "../models/audit.model.js";
import "../models/auditLog.model.js";
import "../models/candidateLead.model.js";
import "../models/department.model.js";
import "../models/designation.model.js";
import "../models/employee.model.js";
import "../models/organization.model.js";
import "../models/permission.model.js";
import "../models/productLead.model.js";
import "../models/project.model.js";
import "../models/projectAssignment.model.js";
import "../models/role.model.js";
import "../models/task.model.js";
import "../models/team.model.js";
import "../models/user.model.js";
import "../models/websiteLead.model.js";
import "../models/demoRequest.model.js";
import "../models/partner.model.js";
import "../models/emailTemplate.model.js";
import "../models/emailCampaign.model.js";
import "../models/pageVisit.model.js";
import "../models/attendance.model.js";
import "../models/attendanceCorrection.model.js";
import "../models/attendanceSettings.model.js";
import "../models/attendanceImportBatch.model.js";
import "../models/leaveType.model.js";
import "../models/leavePolicy.model.js";
import "../models/employeeLeaveBalance.model.js";
import "../models/leaveRequest.model.js";
import "../models/leaveTransaction.model.js";
import "../models/leaveSettings.model.js";
import "../models/location.model.js";
import "../models/holiday.model.js";
import "../models/incidentOption.model.js";
import "../models/supportTicket.model.js";
import "../models/supportTicketActivity.model.js";
import "../models/supportTicketAttachment.model.js";
import "../models/supportTicketComment.model.js";
import "../models/supportTicketCounter.model.js";
import "../models/salaryComponent.model.js";
import "../models/salaryTemplate.model.js";
import "../models/module.model.js";
import "../models/moduleCategory.model.js";
import "../models/planModule.model.js";

import "../models/organizationModule.model.js";
import "../models/internal/subscriptionPlan.model.js";
import "../models/internal/organizationSubscription.model.js";
import "../models/internal/internalAdmin.model.js";

const createIndexes = async () => {
  await connectDatabase();

  try {
    for (const modelName of mongoose.modelNames()) {
      await mongoose.model(modelName).createIndexes();
      console.log(`Indexes created for ${modelName}`);
    }
  } finally {
    await mongoose.disconnect();
  }
};

createIndexes().catch((error) => {
  console.error("Index creation failed:", error.message);
  process.exitCode = 1;
});
