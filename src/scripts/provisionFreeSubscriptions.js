import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import Organization from "../models/organization.model.js";
import { provisionFreeSubscription } from "../services/internal/freeSubscription.service.js";

try {
  await connectDatabase();
  const organizations = await Organization.find({ currentSubscriptionId: null }).select("_id").lean();

  for (const organization of organizations) {
    await provisionFreeSubscription(organization._id);
  }

  console.log(`Provisioned the Free plan for ${organizations.length} organization(s)`);
} finally {
  await mongoose.disconnect();
}
