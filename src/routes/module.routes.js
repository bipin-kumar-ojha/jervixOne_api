import express from "express";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { getCustomerModules, myModules } from "../controllers/module.controller.js";

const router = express.Router();

// Customer Portal endpoints: returns accessible modules based on active subscription, overrides, and user RBAC
router.get("/", authMiddleware, getCustomerModules);
router.get("/me", authMiddleware, getCustomerModules);
router.get("/effective", authMiddleware, myModules);

export default router;
