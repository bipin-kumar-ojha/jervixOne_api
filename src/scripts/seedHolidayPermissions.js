import mongoose from "mongoose";
import dotenv from "dotenv";
import { Permission } from "../models/permission.model.js";
import { Role } from "../models/role.model.js";
import { PERMISSIONS } from "../constants/permissions.js";

dotenv.config();
await mongoose.connect(process.env.MONGODB_URI);

const definitions = [
  [PERMISSIONS.HOLIDAYS_VIEW, "View organization holidays"],
  [PERMISSIONS.HOLIDAYS_CREATE, "Create organization holidays"],
  [PERMISSIONS.HOLIDAYS_UPDATE, "Update organization holidays"],
  [PERMISSIONS.HOLIDAYS_DELETE, "Delete organization holidays"],
];

try {
  for (const [key, description] of definitions) {
    await Permission.updateOne(
      { key, organizationId: null },
      { $set: { module: "holidays", description }, $setOnInsert: { key, organizationId: null } },
      { upsert: true },
    );
  }

  const managePermissions = definitions.map(([key]) => key);
  await Role.updateMany(
    { name: { $in: ["Admin", "HR"] } },
    { $addToSet: { permissions: { $each: managePermissions } } },
  );
  await Role.updateMany(
    { name: { $in: ["Employee", "Manager", "Viewer"] } },
    { $addToSet: { permissions: PERMISSIONS.HOLIDAYS_VIEW } },
  );

  console.log("Holiday permissions and default role assignments seeded");
} finally {
  await mongoose.disconnect();
}
