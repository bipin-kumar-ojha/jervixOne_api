import express from "express";
import { body } from "express-validator";
import { login, logout, me, refresh } from "../../controllers/internal/auth.controller.js";
import { internalAuthMiddleware } from "../../middlewares/internal/internalAuthToken.middleware.js";
import { requireInternalAdmin } from "../../middlewares/internal/internalAuth.middleware.js";
import { loginRateLimiter } from "../../middlewares/rateLimit.middleware.js";
import { validateRequest } from "../../middlewares/validateRequest.js";

const router = express.Router();

router.post(
  "/login",
  loginRateLimiter,
  body().custom((payload) => {
    if (!payload.identifier && !payload.email && !payload.username) {
      throw new Error("Username or email required");
    }
    return true;
  }),
  body("identifier").optional().isString().trim().isLength({ min: 3, max: 254 }),
  body("email").optional().trim().isEmail().withMessage("Valid email required"),
  body("username").optional().isString().trim().isLength({ min: 3, max: 50 }),
  body("password").notEmpty().withMessage("Password required"),
  validateRequest,
  login,
);

router.post("/refresh", body("refreshToken").notEmpty().withMessage("Refresh token required"), validateRequest, refresh);
router.get("/me", internalAuthMiddleware, requireInternalAdmin, me);
router.post("/logout", internalAuthMiddleware, requireInternalAdmin, logout);

export default router;
