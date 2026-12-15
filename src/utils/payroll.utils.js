import { ApiError } from "./ApiError.js";

const categoryDefaults = {
  earning: { affectsGross: true, affectsNetPay: true, affectsCTC: true },
  deduction: { affectsGross: false, affectsNetPay: true, affectsCTC: false },
  employer_contribution: { affectsGross: false, affectsNetPay: false, affectsCTC: true },
};

export const normalizeComponentCode = (value) => String(value ?? "").trim().toUpperCase();

export const resolveSalaryComponentDefaults = (payload, current = {}) => {
  const data = {
    defaultValue: 0, percentage: 0, percentageBase: "none", customBaseComponentCodes: [],
    isTaxable: false, isStatutory: false, statutoryType: "none", isAttendanceLinked: false,
    attendanceLinkType: "none", isRecurring: true, isVisibleOnPayslip: true, displayOrder: 0,
    status: "active", ...current, ...payload,
  };
  const defaults = categoryDefaults[data.category] || {};
  for (const [key, value] of Object.entries(defaults)) {
    if (payload[key] === undefined && (current[key] === undefined || payload.category !== undefined)) data[key] = value;
  }
  if (data.category === "employer_contribution") data.affectsNetPay = false;
  if (data.calculationType === "fixed") data.percentage = 0;
  if (data.percentageBase !== "custom") data.customBaseComponentCodes = [];
  if (data.isStatutory === false) data.statutoryType = "none";
  if (data.attendanceLinkType && data.attendanceLinkType !== "none") data.isAttendanceLinked = true;
  if (data.isAttendanceLinked === false) data.attendanceLinkType = "none";
  if (payload.isProratable === undefined && (current.isProratable === undefined || payload.calculationType !== undefined || payload.category !== undefined)) {
    data.isProratable = data.calculationType === "fixed" && data.category === "earning";
  }
  return data;
};

export const assertSalaryComponentRules = (data) => {
  if (data.category === "employer_contribution" && data.affectsNetPay) throw new ApiError(422, "Employer contributions cannot affect net pay.");
  if (data.calculationType === "percentage") {
    if (!(Number(data.percentage) > 0 && Number(data.percentage) <= 100)) throw new ApiError(422, "Percentage must be greater than 0 and at most 100.");
    if (!data.percentageBase || data.percentageBase === "none") throw new ApiError(422, "Percentage base is required for percentage components.");
  }
  if (data.percentageBase === "custom" && !data.customBaseComponentCodes?.length) throw new ApiError(422, "At least one custom base component code is required.");
  if (!data.isStatutory && data.statutoryType !== "none") throw new ApiError(422, "Statutory type must be none when the component is not statutory.");
  if (data.attendanceLinkType !== "none" && !data.isAttendanceLinked) throw new ApiError(422, "Attendance-linked components must enable isAttendanceLinked.");
  if (data.isAttendanceLinked && data.attendanceLinkType === "none") throw new ApiError(422, "Attendance link type is required when attendance linking is enabled.");
  return data;
};
