import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import { SubscriptionPlan } from "../models/internal/subscriptionPlan.model.js";

const features = [
  "employees", "departments", "designations", "teams", "attendance",
  "leave", "projects", "tasks", "time_tracking", "support_tickets",
  "reports", "documents", "knowledge_base", "announcements", "social_hub",
];

try {
  await connectDatabase();
  const result = await SubscriptionPlan.updateOne(
    { code: "JERVIXONE_LAUNCH" },
    {
      $setOnInsert: {
        name: "JervixOne Launch",
        code: "JERVIXONE_LAUNCH",
        description: "JervixOne launch subscription",
        pricing: { monthly: 1499 },
        currency: "INR",
        limits: { maxEmployees: 50, storageGB: 10, socialAccounts: 2 },
        features,
        status: "active",
        isPublic: true,
        sortOrder: 1,
      },
    },
    { upsert: true },
  );

  console.log(result.upsertedCount ? "JervixOne Launch plan created" : "JervixOne Launch plan already exists");
} finally {
  await mongoose.disconnect();
}
