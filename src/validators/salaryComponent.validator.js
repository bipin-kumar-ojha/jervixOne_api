import { body, param, query } from "express-validator";
import { SALARY_COMPONENT_ATTENDANCE_LINK_TYPES, SALARY_COMPONENT_CALCULATION_TYPES, SALARY_COMPONENT_CATEGORIES, SALARY_COMPONENT_CODE_PATTERN, SALARY_COMPONENT_PERCENTAGE_BASES, SALARY_COMPONENT_STATUSES, SALARY_COMPONENT_STATUTORY_TYPES } from "../constants/payroll.constants.js";

export const editableFields = ["name", "code", "description", "category", "calculationType", "defaultValue", "percentage", "percentageBase", "customBaseComponentCodes", "isTaxable", "isStatutory", "statutoryType", "affectsGross", "affectsNetPay", "affectsCTC", "isProratable", "isAttendanceLinked", "attendanceLinkType", "isRecurring", "isVisibleOnPayslip", "displayOrder", "status"];
const rejectUnknown = (allowed, requireValue = false) => body().custom((payload) => {
  const unknown = Object.keys(payload || {}).filter((key) => !allowed.includes(key));
  if (unknown.length) throw new Error(`Unknown fields: ${unknown.join(", ")}`);
  if (requireValue && !Object.keys(payload || {}).length) throw new Error("At least one field must be supplied.");
  return true;
});
const field = (name, patch) => body(name)[patch ? "optional" : "exists"]();

export const componentBodyValidation = (patch = false) => [
  rejectUnknown(editableFields, patch),
  field("name", patch).isString().trim().isLength({ min: 2, max: 100 }),
  field("code", patch).isString().trim().customSanitizer((v) => v.toUpperCase()).matches(SALARY_COMPONENT_CODE_PATTERN).isLength({ max: 30 }),
  body("description").optional().isString().trim().isLength({ max: 500 }),
  field("category", patch).isIn(SALARY_COMPONENT_CATEGORIES), field("calculationType", patch).isIn(SALARY_COMPONENT_CALCULATION_TYPES),
  body("defaultValue").optional().isFloat({ min: 0 }).toFloat(), body("percentage").optional().isFloat({ min: 0, max: 100 }).toFloat(),
  body("percentageBase").optional().isIn(SALARY_COMPONENT_PERCENTAGE_BASES), body("customBaseComponentCodes").optional().isArray({ max: 100 }),
  body("customBaseComponentCodes.*").isString().trim().customSanitizer((v) => v.toUpperCase()).matches(SALARY_COMPONENT_CODE_PATTERN).isLength({ max: 30 }),
  ...["isTaxable", "isStatutory", "affectsGross", "affectsNetPay", "affectsCTC", "isProratable", "isAttendanceLinked", "isRecurring", "isVisibleOnPayslip"].map((key) => body(key).optional().isBoolean()),
  body("statutoryType").optional().isIn(SALARY_COMPONENT_STATUTORY_TYPES), body("attendanceLinkType").optional().isIn(SALARY_COMPONENT_ATTENDANCE_LINK_TYPES),
  body("displayOrder").optional().isInt({ min: 0 }).toInt(), body("status").optional().isIn(SALARY_COMPONENT_STATUSES),
];
export const componentIdValidation = param("id").isMongoId().withMessage("Invalid salary component ID.");
export const statusValidation = [rejectUnknown(["status", "reason"]), body("status").isIn(SALARY_COMPONENT_STATUSES), body("reason").optional().isString().trim().isLength({ max: 500 }), body().custom((v) => { if (v.status === "inactive" && !v.reason?.trim()) throw new Error("Deactivation reason is required."); return true; })];
export const listValidation = [query("search").optional().trim().isLength({ max: 100 }), query("category").optional().isIn(SALARY_COMPONENT_CATEGORIES), query("calculationType").optional().isIn(SALARY_COMPONENT_CALCULATION_TYPES), query("status").optional().isIn(SALARY_COMPONENT_STATUSES), query("statutoryType").optional().isIn(SALARY_COMPONENT_STATUTORY_TYPES), query("attendanceLinkType").optional().isIn(SALARY_COMPONENT_ATTENDANCE_LINK_TYPES), ...["isTaxable", "isStatutory", "isAttendanceLinked", "isSystemDefined"].map((key) => query(key).optional().isBoolean()), query("page").optional().isInt({ min: 1 }), query("limit").optional().isInt({ min: 1, max: 100 }), query("sortBy").optional().isIn(["displayOrder", "name", "code", "category", "createdAt", "updatedAt"]), query("sortOrder").optional().isIn(["asc", "desc"])];
export const optionsValidation = [query("category").optional().isIn(SALARY_COMPONENT_CATEGORIES), query("calculationType").optional().isIn(SALARY_COMPONENT_CALCULATION_TYPES)];

