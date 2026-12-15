import express from "express";
import { body, param, query } from "express-validator";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import { requirePermission } from "../middlewares/rbac.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import { PERMISSIONS } from "../constants/permissions.js";
import { HOLIDAY_APPLICABILITY, HOLIDAY_STATUSES, HOLIDAY_TYPES } from "../models/holiday.model.js";
import { isCalendarDate } from "../utils/holiday.util.js";
import * as controller from "../controllers/holiday.controller.js";

const router = express.Router();
router.use(authMiddleware);

const calendarDate = (field) => query(field).optional().custom(isCalendarDate).withMessage(`${field} must use YYYY-MM-DD format.`);
const locationQuery = query("locationId").optional().isMongoId().withMessage("Invalid locationId.");
const id = param("id").isMongoId().withMessage("Invalid holiday ID.");
const validateRange = query().custom((value) => {
  if (value.month && (value.startDate || value.endDate || value.year)) throw new Error("month cannot be combined with a date range or year.");
  if (value.year && (value.startDate || value.endDate)) throw new Error("year cannot be combined with a date range.");
  if (value.startDate && value.endDate && value.startDate > value.endDate) throw new Error("startDate cannot be after endDate.");
  return true;
});
const listValidation = [
  query("month").optional().matches(/^\d{4}-(0[1-9]|1[0-2])$/).withMessage("month must use YYYY-MM."),
  calendarDate("startDate"), calendarDate("endDate"), query("year").optional().isInt({ min: 1000, max: 9999 }),
  locationQuery, query("type").optional().isIn(HOLIDAY_TYPES), query("status").optional().isIn(HOLIDAY_STATUSES),
  query("search").optional().trim().isLength({ max: 100 }), query("page").optional().isInt({ min: 1 }),
  query("limit").optional().isInt({ min: 1, max: 100 }), query("sort").optional().isIn(["date", "name", "createdAt"]),
  query("order").optional().isIn(["asc", "desc"]), validateRange,
];
const bodyValidation = (patch = false) => [
  body().custom((payload) => {
    const allowed = ["name", "date", "type", "appliesTo", "locationIds", "isPaid", "description", "color", "status"];
    const unknown = Object.keys(payload).filter((key) => !allowed.includes(key));
    if (unknown.length) throw new Error(`Unknown fields: ${unknown.join(", ")}`);
    if (patch && !Object.keys(payload).length) throw new Error("At least one field must be supplied.");
    return true;
  }),
  body("name")[patch ? "optional" : "exists"]().isString().trim().isLength({ min: 2, max: 100 }),
  body("date")[patch ? "optional" : "exists"]().custom(isCalendarDate).withMessage("Date must use YYYY-MM-DD format."),
  body("type")[patch ? "optional" : "exists"]().isIn(HOLIDAY_TYPES),
  body("appliesTo")[patch ? "optional" : "exists"]().isIn(HOLIDAY_APPLICABILITY),
  body("locationIds").optional().isArray({ max: 100 }),
  body("locationIds.*").isMongoId().withMessage("Invalid location ID."),
  body("isPaid").optional().isBoolean(),
  body("description").optional().isString().trim().isLength({ max: 500 }),
  body("color").optional({ values: "falsy" }).matches(/^#[0-9A-Fa-f]{6}$/).withMessage("Color must be a six-digit hex color."),
  body("status").optional().isIn(HOLIDAY_STATUSES),
];

router.get("/summary", requirePermission(PERMISSIONS.HOLIDAYS_VIEW), query("year").optional().isInt({ min: 1000, max: 9999 }), locationQuery, calendarDate("from"), validateRequest, controller.summary);
router.get("/upcoming", requirePermission(PERMISSIONS.HOLIDAYS_VIEW), calendarDate("from"), query("days").optional().isInt({ min: 1, max: 366 }), locationQuery, query("limit").optional().isInt({ min: 1, max: 100 }), validateRequest, controller.upcoming);
router.get("/meta", requirePermission(PERMISSIONS.HOLIDAYS_VIEW), controller.meta);
router.get("/", requirePermission(PERMISSIONS.HOLIDAYS_VIEW), ...listValidation, validateRequest, controller.list);
router.get("/:id", requirePermission(PERMISSIONS.HOLIDAYS_VIEW), id, validateRequest, controller.getOne);
router.post("/", requirePermission(PERMISSIONS.HOLIDAYS_CREATE), ...bodyValidation(), validateRequest, controller.create);
router.patch("/:id", requirePermission(PERMISSIONS.HOLIDAYS_UPDATE), id, ...bodyValidation(true), validateRequest, controller.update);
router.delete("/:id", requirePermission(PERMISSIONS.HOLIDAYS_DELETE), id, validateRequest, controller.remove);

export default router;
