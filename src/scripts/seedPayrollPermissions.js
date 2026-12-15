import mongoose from "mongoose";
import dotenv from "dotenv";
import { Permission } from "../models/permission.model.js";
import { Role } from "../models/role.model.js";
import { PERMISSIONS } from "../constants/permissions.js";

dotenv.config(); await mongoose.connect(process.env.MONGODB_URI);
const definitions = [[PERMISSIONS.PAYROLL_SALARY_COMPONENT_VIEW, "View salary components"], [PERMISSIONS.PAYROLL_SALARY_COMPONENT_CREATE, "Create salary components"], [PERMISSIONS.PAYROLL_SALARY_COMPONENT_UPDATE, "Update salary components"], [PERMISSIONS.PAYROLL_SALARY_COMPONENT_STATUS_UPDATE, "Activate or deactivate salary components"], [PERMISSIONS.PAYROLL_SALARY_COMPONENT_SETUP, "Initialize default salary components"], [PERMISSIONS.PAYROLL_SALARY_TEMPLATE_VIEW, "View salary templates"], [PERMISSIONS.PAYROLL_SALARY_TEMPLATE_CREATE, "Create and duplicate salary templates"], [PERMISSIONS.PAYROLL_SALARY_TEMPLATE_UPDATE, "Update salary templates"], [PERMISSIONS.PAYROLL_SALARY_TEMPLATE_STATUS_UPDATE, "Activate or deactivate salary templates"]];
try {
  for (const [key, description] of definitions) await Permission.updateOne({ key, organizationId: null }, { $set: { module: "payroll", description }, $setOnInsert: { key, organizationId: null } }, { upsert: true });
  await Role.updateMany({ name: { $in: ["Admin", "HR"] } }, { $addToSet: { permissions: { $each: definitions.map(([key]) => key) } } });
  console.log("Payroll permissions seeded");
} finally { await mongoose.disconnect(); }
