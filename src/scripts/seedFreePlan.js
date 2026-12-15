import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import { SubscriptionPlan } from "../models/internal/subscriptionPlan.model.js";

try {
  await connectDatabase();
  const result = await SubscriptionPlan.updateOne(
    { code: "FREE" },
    {
      $setOnInsert: {
        name: "Free Plan",
        code: "FREE",
        description: "Free access for up to 5 users and 5 employees.",
        pricing: { monthly: 0, yearly: 0 },
        currency: "INR",
        limits: { maxEmployees: 5, storageGB: 0, socialAccounts: 0 },
        features: [],
        status: "active",
        isPublic: true,
        sortOrder: 0,
      },
    },
    { upsert: true },
  );

  console.log(result.upsertedCount ? "Free plan created" : "Free plan already exists");
} finally {
  await mongoose.disconnect();
}
