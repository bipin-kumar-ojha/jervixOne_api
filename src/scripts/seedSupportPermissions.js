import mongoose from "mongoose";
import dotenv from "dotenv";
import { PERMISSIONS } from "../constants/permissions.js";
import { Permission } from "../models/permission.model.js";
import { Role } from "../models/role.model.js";
dotenv.config();
await mongoose.connect(process.env.MONGODB_URI);
const definitions = {
  [PERMISSIONS.SUPPORT_TICKETS_VIEW]: "View support tickets allowed by access scope",
  [PERMISSIONS.SUPPORT_TICKETS_VIEW_ALL]: "View all support tickets in the organization",
  [PERMISSIONS.SUPPORT_TICKETS_CREATE]: "Raise support tickets",
  [PERMISSIONS.SUPPORT_TICKETS_UPDATE]: "Update support tickets",
  [PERMISSIONS.SUPPORT_TICKETS_ASSIGN]: "Assign support tickets",
  [PERMISSIONS.SUPPORT_TICKETS_CHANGE_STATUS]: "Change support ticket status",
  [PERMISSIONS.SUPPORT_TICKETS_COMMENT]: "Comment on support tickets",
  [PERMISSIONS.SUPPORT_TICKETS_INTERNAL_NOTE]: "Add internal support notes",
  [PERMISSIONS.SUPPORT_TICKETS_EDIT_SLA]: "Edit support ticket SLA",
  [PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS]: "Manage incident options",
  [PERMISSIONS.SUPPORT_TICKETS_DELETE]: "Delete support tickets",
  [PERMISSIONS.SUPPORT_TICKETS_EXPORT]: "Export support tickets",
};
await Promise.all(Object.entries(definitions).map(([key, description]) => Permission.updateOne({ key, organizationId: null }, { $setOnInsert: { key, organizationId: null }, $set: { module: "supportTickets", description } }, { upsert: true })));
const employee = [PERMISSIONS.SUPPORT_TICKETS_VIEW,PERMISSIONS.SUPPORT_TICKETS_CREATE,PERMISSIONS.SUPPORT_TICKETS_COMMENT];
const agent = [PERMISSIONS.SUPPORT_TICKETS_VIEW,PERMISSIONS.SUPPORT_TICKETS_VIEW_ALL,PERMISSIONS.SUPPORT_TICKETS_UPDATE,PERMISSIONS.SUPPORT_TICKETS_ASSIGN,PERMISSIONS.SUPPORT_TICKETS_CHANGE_STATUS,PERMISSIONS.SUPPORT_TICKETS_COMMENT,PERMISSIONS.SUPPORT_TICKETS_INTERNAL_NOTE];
const all = Object.keys(definitions);
for (const [name, permissions] of [["Employee",employee],["Support Agent",agent],["Admin",all],["HR",all]]) {
  await Role.updateOne(
    { name, organizationId: null },
    { $setOnInsert: { name, organizationId: null, description: `${name} default role` }, $addToSet: { permissions: { $each: permissions } } },
    { upsert: true },
  );
}
console.log("Support permissions and default-role grants seeded.");
await mongoose.disconnect();
