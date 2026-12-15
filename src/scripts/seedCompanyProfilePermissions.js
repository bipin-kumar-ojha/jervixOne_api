import mongoose from "mongoose";
import dotenv from "dotenv";
import { PERMISSIONS } from "../constants/permissions.js";
import { Permission } from "../models/permission.model.js";
import { Role } from "../models/role.model.js";
dotenv.config();
await mongoose.connect(process.env.MONGODB_URI);
const descriptions = {
  [PERMISSIONS.COMPANY_PROFILE_VIEW]: "View Company Profile",
  [PERMISSIONS.COMPANY_PROFILE_UPDATE]: "Update Company Profile",
  [PERMISSIONS.COMPANY_PROFILE_VIEW_LEGAL]: "View Company Legal Information",
  [PERMISSIONS.COMPANY_PROFILE_UPDATE_LEGAL]: "Update Company Legal Information",
  [PERMISSIONS.COMPANY_PROFILE_MANAGE_BRANDING]: "Manage Company Branding",
  [PERMISSIONS.LOCATIONS_VIEW]: "View Office Locations",
  [PERMISSIONS.LOCATIONS_CREATE]: "Create Office Locations",
  [PERMISSIONS.LOCATIONS_UPDATE]: "Update Office Locations",
  [PERMISSIONS.LOCATIONS_DELETE]: "Delete Office Locations",
};
await Promise.all(Object.entries(descriptions).map(([key, description]) => Permission.updateOne(
  { key, organizationId: null },
  { $setOnInsert: { key, organizationId: null }, $set: { module: key.startsWith("locations.") ? "locations" : "companyProfile", description } },
  { upsert: true },
)));
const employee = [PERMISSIONS.COMPANY_PROFILE_VIEW, PERMISSIONS.LOCATIONS_VIEW];
const admin = Object.keys(descriptions);
await Role.updateMany({ name: "Employee" }, { $addToSet: { permissions: { $each: employee } } });
await Role.updateMany({ name: { $in: ["Admin", "HR"] } }, { $addToSet: { permissions: { $each: admin } } });
console.log("Company profile and location permissions seeded.");
await mongoose.disconnect();
