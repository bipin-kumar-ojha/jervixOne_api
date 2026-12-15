import { SalaryComponent } from "../models/salaryComponent.model.js";
import { SalaryTemplate } from "../models/salaryTemplate.model.js";
import { ApiError } from "../utils/ApiError.js";
import { normalizeComponentCode } from "../utils/payroll.utils.js";

const summaryKeys = ["monthlyFixedEarnings", "monthlyFixedDeductions", "monthlyEmployerContributions", "monthlyGrossEstimate", "monthlyCTCEstimate", "annualGrossEstimate", "annualCTCEstimate"];
const overrideKeys = ["value", "percentage", "percentageBase", "customBaseComponentCodes", "displayOrder", "isVisibleOnPayslip", "isProratable"];
const round = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const idString = (value) => value?._id ? String(value._id) : value ? String(value) : null;
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const calculateSalaryTemplateSummary = (components = []) => {
  const amounts = new Map(); const warnings = []; const pending = [];
  for (const component of components) {
    if (!component.isRecurring) continue;
    if (component.calculationType === "fixed" || (component.calculationType === "variable" && Number(component.value) > 0)) amounts.set(component.code, Number(component.value) || 0);
    else if (component.calculationType === "percentage") pending.push(component);
    else if (component.calculationType === "formula_placeholder") warnings.push(`${component.code} is a formula placeholder and is not included in salary estimates.`);
  }
  let progressed = true;
  while (pending.length && progressed) {
    progressed = false;
    for (let index = pending.length - 1; index >= 0; index -= 1) {
      const component = pending[index]; let base;
      if (component.percentageBase === "basic") base = amounts.get("BASIC");
      if (component.percentageBase === "custom") {
        const codes = component.customBaseComponentCodes || [];
        if (codes.every((code) => amounts.has(code))) base = codes.reduce((sum, code) => sum + amounts.get(code), 0);
      }
      if (component.percentageBase === "gross") {
        const candidates = components.filter((v) => v.code !== component.code && v.affectsGross && v.category === "earning" && v.isRecurring);
        if (candidates.every((v) => amounts.has(v.code))) base = candidates.reduce((sum, v) => sum + amounts.get(v.code), 0);
      }
      if (component.percentageBase === "ctc") {
        const candidates = components.filter((v) => v.code !== component.code && v.affectsCTC && v.isRecurring);
        if (candidates.every((v) => amounts.has(v.code))) base = candidates.reduce((sum, v) => sum + amounts.get(v.code), 0);
      }
      if (base !== undefined) { amounts.set(component.code, round(base * Number(component.percentage) / 100)); pending.splice(index, 1); progressed = true; }
    }
  }
  for (const component of pending) warnings.push(`${component.code} percentage base could not be safely resolved and is not included in salary estimates.`);
  const total = (predicate) => round(components.filter((v) => v.isRecurring && predicate(v) && amounts.has(v.code)).reduce((sum, v) => sum + amounts.get(v.code), 0));
  const monthlyFixedEarnings = total((v) => v.category === "earning" && v.affectsGross);
  const monthlyFixedDeductions = total((v) => v.category === "deduction" && v.affectsNetPay);
  const monthlyEmployerContributions = total((v) => v.category === "employer_contribution" && v.affectsCTC);
  const monthlyGrossEstimate = monthlyFixedEarnings;
  const monthlyCTCEstimate = round(total((v) => v.category === "earning" && v.affectsCTC) + monthlyEmployerContributions);
  return { totals: { monthlyFixedEarnings, monthlyFixedDeductions, monthlyEmployerContributions, monthlyGrossEstimate, monthlyCTCEstimate, annualGrossEstimate: round(monthlyGrossEstimate * 12), annualCTCEstimate: round(monthlyCTCEstimate * 12) }, warnings };
};

const serializeComponent = (value) => ({ ...value, componentId: idString(value.componentId), customBaseComponentCodes: value.customBaseComponentCodes || [] });
export const serializeSalaryTemplate = (record, warnings) => {
  const v = record?.toObject ? record.toObject() : { ...record };
  const calculated = warnings === undefined ? calculateSalaryTemplateSummary(v.components || []) : { warnings };
  return { id: String(v._id), name: v.name, code: v.code, description: v.description || "", components: (v.components || []).map(serializeComponent), summary: Object.fromEntries(summaryKeys.map((key) => [key, v[key] || 0])), status: v.status, numberOfComponents: v.components?.length || 0, isSystemDefined: Boolean(v.isSystemDefined), createdBy: idString(v.createdBy), updatedBy: idString(v.updatedBy), deactivatedBy: idString(v.deactivatedBy), deactivatedAt: v.deactivatedAt?.toISOString?.() || v.deactivatedAt, deactivationReason: v.deactivationReason, createdAt: v.createdAt?.toISOString?.() || v.createdAt, updatedAt: v.updatedAt?.toISOString?.() || v.updatedAt, warnings: calculated.warnings };
};

const duplicateError = (error) => { if (error?.code === 11000) throw new ApiError(409, "A salary template with this code already exists in the organization."); throw error; };
const normalizeTemplateCode = (value) => normalizeComponentCode(value);
const validateTemplateComponents = (components) => {
  if (!components.some((v) => v.category === "earning")) throw new ApiError(422, "At least one earning component is required.");
  const codes = components.map((v) => v.code);
  if (new Set(codes).size !== codes.length) throw new ApiError(422, "Duplicate salary components are not allowed in a template.");
  for (const component of components) {
    if (component.category === "employer_contribution" && component.affectsNetPay) throw new ApiError(422, "Employer contributions cannot affect net pay.");
    if (component.calculationType === "percentage") {
      if (!(component.percentage > 0 && component.percentage <= 100) || component.percentageBase === "none") throw new ApiError(422, `Invalid percentage configuration for ${component.code}.`);
      if (component.percentageBase === "custom" && (!component.customBaseComponentCodes.length || component.customBaseComponentCodes.some((code) => !codes.includes(code) || code === component.code))) throw new ApiError(422, `Custom percentage bases for ${component.code} must reference other components in this template.`);
    }
  }
};

const buildSnapshots = async (organizationId, entries) => {
  const ids = entries.map((entry) => entry.componentId);
  if (new Set(ids.map(String)).size !== ids.length) throw new ApiError(422, "Duplicate salary components are not allowed in a template.");
  const records = await SalaryComponent.find({ _id: { $in: ids }, organizationId }).lean();
  if (records.length !== ids.length) throw new ApiError(422, "One or more salary components do not belong to this organization.");
  const byId = new Map(records.map((record) => [String(record._id), record]));
  const snapshots = entries.map((entry) => {
    const source = byId.get(String(entry.componentId));
    if (source.status !== "active") throw new ApiError(422, `Salary component ${source.code} is inactive.`);
    const snapshot = { componentId: source._id, code: source.code, name: source.name, category: source.category, calculationType: source.calculationType, value: source.defaultValue || 0, percentage: source.percentage || 0, percentageBase: source.percentageBase || "none", customBaseComponentCodes: source.customBaseComponentCodes || [], isRecurring: source.isRecurring, isProratable: source.isProratable, isTaxable: source.isTaxable, affectsGross: source.affectsGross, affectsNetPay: source.category === "employer_contribution" ? false : source.affectsNetPay, affectsCTC: source.affectsCTC, isVisibleOnPayslip: source.isVisibleOnPayslip, displayOrder: source.displayOrder, isStatutory: source.isStatutory, statutoryType: source.statutoryType, isAttendanceLinked: source.isAttendanceLinked, attendanceLinkType: source.attendanceLinkType };
    for (const key of overrideKeys) if (entry[key] !== undefined) snapshot[key] = entry[key];
    snapshot.customBaseComponentCodes = [...new Set((snapshot.customBaseComponentCodes || []).map(normalizeTemplateCode))];
    return snapshot;
  });
  validateTemplateComponents(snapshots); return snapshots;
};

const summaryFields = (components) => calculateSalaryTemplateSummary(components);
export const isSalaryTemplateInUse = async (templateId, organizationId) => { void templateId; void organizationId; return false; }; // EmployeeSalaryStructure is intentionally not implemented yet.

export const create = async (organizationId, userId, input) => {
  const components = await buildSnapshots(organizationId, input.components); const calculated = summaryFields(components);
  try { const record = await SalaryTemplate.create({ organizationId, createdBy: userId, name: input.name.trim(), code: normalizeTemplateCode(input.code), description: input.description?.trim() || "", status: input.status || "active", components, ...calculated.totals }); return serializeSalaryTemplate(record, calculated.warnings); } catch (error) { duplicateError(error); }
};

export const list = async (organizationId, query) => {
  const page = Number(query.page || 1); const limit = Math.min(Number(query.limit || 20), 100); const filter = { organizationId };
  if (query.status) filter.status = query.status;
  if (query.search) { const value = escapeRegex(query.search); filter.$or = ["name", "code", "description"].map((key) => ({ [key]: { $regex: value, $options: "i" } })); }
  const direction = query.sortOrder === "asc" ? 1 : -1; const sortBy = query.sortBy || "createdAt";
  const [rows, total] = await Promise.all([SalaryTemplate.find(filter).select("name code components monthlyGrossEstimate monthlyCTCEstimate annualCTCEstimate status createdAt updatedAt").sort({ [sortBy]: direction, _id: direction }).skip((page - 1) * limit).limit(limit).lean(), SalaryTemplate.countDocuments(filter)]);
  return { data: rows.map((v) => ({ id: String(v._id), name: v.name, code: v.code, numberOfComponents: v.components?.length || 0, monthlyGrossEstimate: v.monthlyGrossEstimate, monthlyCTCEstimate: v.monthlyCTCEstimate, annualCTCEstimate: v.annualCTCEstimate, status: v.status, createdAt: v.createdAt, updatedAt: v.updatedAt })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

const findRecord = async (organizationId, id) => { const record = await SalaryTemplate.findOne({ _id: id, organizationId }); if (!record) throw new ApiError(404, "Salary template not found."); return record; };
export const getOne = async (organizationId, id) => serializeSalaryTemplate(await findRecord(organizationId, id));

export const update = async (organizationId, userId, id, input) => {
  const record = await findRecord(organizationId, id); const before = record.toObject();
  if (input.name !== undefined) record.name = input.name.trim(); if (input.description !== undefined) record.description = input.description.trim();
  let warnings;
  if (input.components !== undefined) { record.components = await buildSnapshots(organizationId, input.components); const calculated = summaryFields(record.components); summaryKeys.forEach((key) => { record[key] = calculated.totals[key]; }); warnings = calculated.warnings; }
  record.updatedBy = userId; await record.save(); return { before, data: serializeSalaryTemplate(record, warnings) };
};

export const updateStatus = async (organizationId, userId, id, status, reason) => {
  const record = await findRecord(organizationId, id); if (record.status === status) throw new ApiError(409, `Salary template is already ${status}.`);
  const before = record.toObject(); record.status = status; record.updatedBy = userId;
  if (status === "inactive") { if (!reason?.trim()) throw new ApiError(422, "Deactivation reason is required."); record.deactivatedBy = userId; record.deactivatedAt = new Date(); record.deactivationReason = reason.trim(); }
  else { record.deactivatedBy = null; record.deactivatedAt = null; record.deactivationReason = null; }
  await record.save(); return { before, data: serializeSalaryTemplate(record) };
};

export const duplicate = async (organizationId, userId, id, input) => {
  const original = await findRecord(organizationId, id); const components = await buildSnapshots(organizationId, original.components.map((v) => v.toObject ? v.toObject() : v)); const calculated = summaryFields(components);
  try { const record = await SalaryTemplate.create({ organizationId, createdBy: userId, name: input.name.trim(), code: normalizeTemplateCode(input.code), description: original.description, components, status: "active", ...calculated.totals }); return { sourceId: String(original._id), data: serializeSalaryTemplate(record, calculated.warnings) }; } catch (error) { duplicateError(error); }
};

export const options = async (organizationId) => { const rows = await SalaryTemplate.find({ organizationId, status: "active" }).select("name code monthlyGrossEstimate monthlyCTCEstimate").sort({ name: 1 }).lean(); return rows.map(({ _id, ...v }) => ({ id: String(_id), ...v })); };
