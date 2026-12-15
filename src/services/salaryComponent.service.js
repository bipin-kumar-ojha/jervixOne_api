import { SalaryComponent } from "../models/salaryComponent.model.js";
import { ApiError } from "../utils/ApiError.js";
import { assertSalaryComponentRules, normalizeComponentCode, resolveSalaryComponentDefaults } from "../utils/payroll.utils.js";

const editable = ["name", "code", "description", "category", "calculationType", "defaultValue", "percentage", "percentageBase", "customBaseComponentCodes", "isTaxable", "isStatutory", "statutoryType", "affectsGross", "affectsNetPay", "affectsCTC", "isProratable", "isAttendanceLinked", "attendanceLinkType", "isRecurring", "isVisibleOnPayslip", "displayOrder", "status"];
const systemEditable = ["name", "description", "isVisibleOnPayslip", "displayOrder"];
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const idString = (value) => value?._id ? String(value._id) : value ? String(value) : null;

export const serializeSalaryComponent = (record) => {
  const v = record?.toObject ? record.toObject() : { ...record };
  return {
    id: String(v._id), name: v.name, code: v.code, description: v.description || "", category: v.category,
    calculationType: v.calculationType, defaultValue: v.defaultValue, percentage: v.percentage, percentageBase: v.percentageBase,
    customBaseComponentCodes: v.customBaseComponentCodes || [], isTaxable: v.isTaxable, isStatutory: v.isStatutory,
    statutoryType: v.statutoryType, affectsGross: v.affectsGross, affectsNetPay: v.affectsNetPay, affectsCTC: v.affectsCTC,
    isProratable: v.isProratable, isAttendanceLinked: v.isAttendanceLinked, attendanceLinkType: v.attendanceLinkType,
    isRecurring: v.isRecurring, isVisibleOnPayslip: v.isVisibleOnPayslip, displayOrder: v.displayOrder, status: v.status,
    isSystemDefined: v.isSystemDefined, isEditable: v.isEditable, createdBy: idString(v.createdBy), updatedBy: idString(v.updatedBy),
    createdAt: v.createdAt?.toISOString?.() || v.createdAt, updatedAt: v.updatedAt?.toISOString?.() || v.updatedAt,
  };
};

const duplicateError = (error) => {
  if (error?.code === 11000) throw new ApiError(409, "A salary component with this code already exists in the organization.");
  throw error;
};
const normalizePayload = (input) => {
  const data = {};
  editable.forEach((key) => { if (input[key] !== undefined) data[key] = input[key]; });
  if (data.name !== undefined) data.name = data.name.trim();
  if (data.code !== undefined) data.code = normalizeComponentCode(data.code);
  if (data.customBaseComponentCodes !== undefined) data.customBaseComponentCodes = [...new Set(data.customBaseComponentCodes.map(normalizeComponentCode))];
  return data;
};
const validateReferences = async (organizationId, data, componentId = null) => {
  if (data.percentageBase !== "custom") return;
  const codes = data.customBaseComponentCodes || [];
  if (codes.includes(data.code)) throw new ApiError(422, "A salary component cannot use itself as a custom base.");
  const count = await SalaryComponent.countDocuments({ organizationId, code: { $in: codes }, ...(componentId && { _id: { $ne: componentId } }) });
  if (count !== codes.length) throw new ApiError(422, "One or more custom base component codes do not exist in this organization.");
};
const validateAttendanceConflict = async (organizationId, data, componentId = null) => {
  if (data.status !== "active" || !data.isAttendanceLinked || data.attendanceLinkType === "none") return;
  const conflict = await SalaryComponent.exists({ organizationId, status: "active", attendanceLinkType: data.attendanceLinkType, ...(componentId && { _id: { $ne: componentId } }) });
  if (conflict) throw new ApiError(409, `An active component is already linked to ${data.attendanceLinkType}.`);
};
const validateComplete = async (organizationId, data, componentId) => {
  assertSalaryComponentRules(data);
  await validateReferences(organizationId, data, componentId);
  await validateAttendanceConflict(organizationId, data, componentId);
};

// Integration point: query Salary Templates and Employee Salary Structures when those modules are introduced.
export const isSalaryComponentInUse = async () => false;

export const create = async (organizationId, userId, input) => {
  const data = resolveSalaryComponentDefaults(normalizePayload(input));
  await validateComplete(organizationId, data);
  try {
    const record = await SalaryComponent.create({ ...data, organizationId, createdBy: userId });
    return serializeSalaryComponent(record);
  } catch (error) { duplicateError(error); }
};

export const list = async (organizationId, query) => {
  const page = Number(query.page || 1); const limit = Math.min(Number(query.limit || 50), 100);
  const filter = { organizationId };
  for (const key of ["category", "calculationType", "status", "statutoryType", "attendanceLinkType"]) if (query[key] !== undefined) filter[key] = query[key];
  for (const key of ["isTaxable", "isStatutory", "isAttendanceLinked", "isSystemDefined"]) if (query[key] !== undefined) filter[key] = query[key] === true || query[key] === "true";
  if (query.search) { const value = escapeRegex(query.search); filter.$or = ["name", "code", "description"].map((key) => ({ [key]: { $regex: value, $options: "i" } })); }
  const direction = query.sortOrder === "desc" ? -1 : 1;
  const sort = query.sortBy ? { [query.sortBy]: direction, _id: direction } : { displayOrder: 1, name: 1, _id: 1 };
  const [records, total] = await Promise.all([SalaryComponent.find(filter).sort(sort).skip((page - 1) * limit).limit(limit), SalaryComponent.countDocuments(filter)]);
  return { data: records.map(serializeSalaryComponent), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

export const getOne = async (organizationId, id) => {
  const record = await SalaryComponent.findOne({ _id: id, organizationId });
  if (!record) throw new ApiError(404, "Salary component not found.");
  return serializeSalaryComponent(record);
};

export const update = async (organizationId, userId, id, input) => {
  const record = await SalaryComponent.findOne({ _id: id, organizationId });
  if (!record) throw new ApiError(404, "Salary component not found.");
  const supplied = normalizePayload(input);
  if (record.isSystemDefined) {
    const restricted = Object.keys(supplied).filter((key) => !systemEditable.includes(key));
    if (restricted.length) throw new ApiError(403, `System-defined component fields cannot be changed: ${restricted.join(", ")}.`);
  }
  if ((supplied.code !== undefined || supplied.category !== undefined) && await isSalaryComponentInUse(id, organizationId)) throw new ApiError(409, "A component in use cannot change code or category.");
  const before = record.toObject();
  const data = resolveSalaryComponentDefaults(supplied, before);
  await validateComplete(organizationId, data, id);
  editable.forEach((key) => { if (data[key] !== undefined) record[key] = data[key]; });
  record.updatedBy = userId;
  try { await record.save(); return { before, data: serializeSalaryComponent(record) }; } catch (error) { duplicateError(error); }
};

export const updateStatus = async (organizationId, userId, id, status, reason) => {
  const record = await SalaryComponent.findOne({ _id: id, organizationId });
  if (!record) throw new ApiError(404, "Salary component not found.");
  if (record.status === status) throw new ApiError(409, `Salary component is already ${status}.`);
  if (status === "inactive" && !reason?.trim()) throw new ApiError(422, "Deactivation reason is required.");
  const before = record.toObject(); record.status = status; record.updatedBy = userId;
  if (status === "inactive") { record.deactivatedBy = userId; record.deactivatedAt = new Date(); record.deactivationReason = reason.trim(); }
  else { record.deactivatedBy = null; record.deactivatedAt = null; record.deactivationReason = null; await validateAttendanceConflict(organizationId, record.toObject(), id); }
  await record.save();
  return { before, data: serializeSalaryComponent(record) };
};

export const options = async (organizationId, query) => {
  const filter = { organizationId, status: "active", ...(query.category && { category: query.category }), ...(query.calculationType && { calculationType: query.calculationType }) };
  const rows = await SalaryComponent.find(filter).select("name code category calculationType defaultValue percentage percentageBase isTaxable isProratable affectsGross affectsNetPay affectsCTC").sort({ displayOrder: 1, name: 1 }).lean();
  return rows.map(({ _id, ...value }) => ({ id: String(_id), ...value }));
};

const defaults = [
  ["Basic Salary", "BASIC", "earning", "fixed", { isTaxable: true, isProratable: true }],
  ["HRA", "HRA", "earning", "percentage", { percentage: 40, percentageBase: "basic", isTaxable: true, isProratable: true }],
  ["Special Allowance", "SPECIAL_ALLOWANCE", "earning", "fixed", { isTaxable: true, isProratable: true }],
  ["Performance Incentive", "PERFORMANCE_INCENTIVE", "earning", "variable", { isRecurring: false, isProratable: false }],
  ["Bonus", "BONUS", "earning", "variable", { isRecurring: false, isProratable: false }],
  ["Overtime", "OVERTIME", "earning", "variable", { isRecurring: false, isProratable: false, isAttendanceLinked: true, attendanceLinkType: "overtime" }],
  ["Loss of Pay", "LOP", "deduction", "variable", { isRecurring: false, isAttendanceLinked: true, attendanceLinkType: "loss_of_pay" }],
  ["Late Deduction", "LATE_DEDUCTION", "deduction", "variable", { isRecurring: false, isAttendanceLinked: true, attendanceLinkType: "late_deduction" }],
  ["Other Deduction", "OTHER_DEDUCTION", "deduction", "variable", { isRecurring: false }],
  ["Employee PF Placeholder", "EMPLOYEE_PF", "deduction", "formula_placeholder", { isStatutory: true, statutoryType: "pf" }],
  ["Employer PF Placeholder", "EMPLOYER_PF", "employer_contribution", "formula_placeholder", { isStatutory: true, statutoryType: "pf" }],
  ["Employee ESI Placeholder", "EMPLOYEE_ESI", "deduction", "formula_placeholder", { isStatutory: true, statutoryType: "esi" }],
  ["Employer ESI Placeholder", "EMPLOYER_ESI", "employer_contribution", "formula_placeholder", { isStatutory: true, statutoryType: "esi" }],
  ["Professional Tax Placeholder", "PROFESSIONAL_TAX", "deduction", "formula_placeholder", { isStatutory: true, statutoryType: "professional_tax" }],
  ["TDS Placeholder", "TDS", "deduction", "formula_placeholder", { isStatutory: true, statutoryType: "tds" }],
].map(([name, code, category, calculationType, extra], displayOrder) => resolveSalaryComponentDefaults({ name, code, category, calculationType, displayOrder, isSystemDefined: true, isEditable: false, ...extra }));

export const setupDefaults = async (organizationId, userId) => {
  const before = await SalaryComponent.countDocuments({ organizationId, code: { $in: defaults.map((v) => v.code) } });
  await SalaryComponent.bulkWrite(defaults.map((data) => ({ updateOne: { filter: { organizationId, code: data.code }, update: { $setOnInsert: { ...data, organizationId, createdBy: userId } }, upsert: true } })), { ordered: false });
  const records = await SalaryComponent.find({ organizationId, code: { $in: defaults.map((v) => v.code) } }).sort({ displayOrder: 1 });
  return { data: records.map(serializeSalaryComponent), createdCount: records.length - before, existingCount: before };
};
