import express from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { getMySubscription, listAvailablePlans, listMySubscriptions } from "../controllers/subscription.controller.js";

const router = express.Router();

router.get("/plans", authMiddleware, listAvailablePlans);
router.get("/me", authMiddleware, getMySubscription);
router.get("/", authMiddleware, listMySubscriptions);

export default router;
