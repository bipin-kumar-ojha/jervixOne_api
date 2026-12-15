import { body, param, query } from "express-validator";

const objectId = (field, required = false) => {
  const validator = body(field).customSanitizer((value) => {
    let candidate = Array.isArray(value) ? value[0] : value;
    if (typeof candidate === "string") {
      try { candidate = JSON.parse(candidate); } catch { /* plain ObjectId */ }
    }
    if (candidate && typeof candidate === "object") candidate = candidate._id || candidate.id || candidate.value;
    return candidate === "" ? null : candidate;
  });
  return (required ? validator.notEmpty() : validator.optional({ nullable: true, checkFalsy: true }))
    .isMongoId().withMessage(`${field} must be a valid ObjectId`);
};

const blockedFields = [
  "salary", "salaryStructure", "payrollEligible", "salaryStatus",
  "currentSalaryStructureId", "organizationId", "createdAt", "createdBy",
];

const rejectBlockedFields = body().custom((value) => {
  const field = blockedFields.find((key) => Object.prototype.hasOwnProperty.call(value, key));
  if (field) throw new Error(`${field} cannot be managed through the Employee API`);
  return true;
});

const formats = [
  body("personalEmail").optional().isEmail().withMessage("personalEmail must be valid"),
  body("officialEmail").optional().isEmail().withMessage("officialEmail must be valid"),
  body("pan").optional().matches(/^[A-Z]{5}[0-9]{4}[A-Z]$/i).withMessage("pan must be valid"),
  body("aadhaar").optional().matches(/^\d{12}$/).withMessage("aadhaar must contain 12 digits"),
  body("ifsc").optional({ nullable: true, checkFalsy: true }).matches(/^[A-Z]{4}0[A-Z0-9]{6}$/i).withMessage("ifsc must be valid"),
  body("phone").optional({ nullable: true, checkFalsy: true }).matches(/^\+?[0-9()\-\s]{7,20}$/).withMessage("phone must be valid"),
  body("emergencyPhone").optional({ nullable: true, checkFalsy: true }).matches(/^\+?[0-9()\-\s]{7,20}$/).withMessage("emergencyPhone must be valid"),
  body("dob").optional().isISO8601({ strict: true }).withMessage("dob must be a valid date"),
  body("dateOfJoining").optional().isISO8601({ strict: true }).withMessage("dateOfJoining must be a valid date"),
  body("gender").optional().isIn(["male", "female", "other"]),
  body("maritalStatus").optional({ nullable: true, checkFalsy: true }).isIn(["single", "married", "divorced", "widowed"]),
  body("employmentType").optional().isIn(["full-time", "contract", "intern"]),
  body("employeeId").optional().trim().notEmpty().matches(/^[A-Za-z0-9][A-Za-z0-9._\-/]*$/).withMessage("employeeId has an invalid format"),
  body("probationPeriod").optional({ nullable: true }).isFloat({ min: 0 }),
  body("lastDrawnSalary").optional({ nullable: true }).isFloat({ min: 0 }),
  body("yearOfPassing").optional({ nullable: true }).isInt({ min: 1900, max: 2200 }),
];

export const validateEmployeeCreate = [
  rejectBlockedFields,
  ...["name", "personalEmail", "officialEmail", "dob", "gender", "permanentAddress", "pan", "aadhaar", "employeeId", "dateOfJoining", "employmentType", "role"]
    .map((field) => body(field).notEmpty().withMessage(`${field} is required`)),
  ...formats,
  objectId("role", true), objectId("department"), objectId("designation"), objectId("manager"), objectId("workLocationId"),
];

export const validateEmployeeUpdate = [
  rejectBlockedFields, ...formats,
  objectId("role"), objectId("department"), objectId("designation"), objectId("manager"), objectId("workLocationId"),
];

export const validateEmployeeId = [param("id").isMongoId().withMessage("Invalid employee id")];

export const validateEmployeeStatus = [
  ...validateEmployeeId,
  body("status").isIn(["active", "inactive"]).withMessage("status must be active or inactive"),
  body("reason").optional({ nullable: true }).isString().trim().isLength({ max: 500 }),
];

export const validateEmployeeList = [
  query("page").optional().isInt({ min: 1 }), query("limit").optional().isInt({ min: 1, max: 200 }),
  query("payrollEligible").optional().isBoolean(), query("sortOrder").optional().isIn(["asc", "desc"]),
];
