import assert from "node:assert/strict";
import test from "node:test";
import mongoose from "mongoose";
import { SalaryTemplate } from "../src/models/salaryTemplate.model.js";
import { calculateSalaryTemplateSummary } from "../src/services/salaryTemplate.service.js";
import { PERMISSIONS } from "../src/constants/permissions.js";
import { requirePermission } from "../src/middlewares/rbac.middleware.js";
import { getAllPermissions } from "../src/controllers/permission.controller.js";

const component = (values = {}) => ({ componentId: new mongoose.Types.ObjectId(), code: "BASIC", name: "Basic", category: "earning", calculationType: "fixed", value: 10000, percentage: 0, percentageBase: "none", customBaseComponentCodes: [], isRecurring: true, isProratable: true, isTaxable: true, affectsGross: true, affectsNetPay: true, affectsCTC: true, isVisibleOnPayslip: true, displayOrder: 0, ...values });

test("salary template schema uses tenant-scoped indexes and component snapshots", () => {
  const indexes = SalaryTemplate.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => options.unique && keys.organizationId === 1 && keys.code === 1));
  assert.ok(indexes.some(([keys]) => keys.organizationId === 1 && keys.status === 1 && keys.name === 1));
  const path = SalaryTemplate.schema.path("components").schema;
  for (const name of ["componentId", "code", "name", "category", "calculationType", "statutoryType", "attendanceLinkType"]) assert.ok(path.path(name));
});

test("fixed earnings, deductions, employer contributions, gross, and CTC are calculated", () => {
  const result = calculateSalaryTemplateSummary([component(), component({ code: "TAX", name: "Tax", category: "deduction", value: 500, affectsGross: false, affectsNetPay: true, affectsCTC: false }), component({ code: "EPF", name: "Employer PF", category: "employer_contribution", value: 1200, affectsGross: false, affectsNetPay: false, affectsCTC: true })]);
  assert.deepEqual(result.totals, { monthlyFixedEarnings: 10000, monthlyFixedDeductions: 500, monthlyEmployerContributions: 1200, monthlyGrossEstimate: 10000, monthlyCTCEstimate: 11200, annualGrossEstimate: 120000, annualCTCEstimate: 134400 });
});

test("percentage components resolve basic and custom bases", () => {
  const result = calculateSalaryTemplateSummary([component(), component({ code: "HRA", name: "HRA", calculationType: "percentage", value: 0, percentage: 40, percentageBase: "basic" }), component({ code: "BONUS_RATE", name: "Bonus rate", calculationType: "percentage", value: 0, percentage: 10, percentageBase: "custom", customBaseComponentCodes: ["BASIC", "HRA"] })]);
  assert.equal(result.totals.monthlyGrossEstimate, 15400); assert.deepEqual(result.warnings, []);
});

test("variable defaults and non-recurring values do not inflate guaranteed totals", () => {
  const result = calculateSalaryTemplateSummary([component(), component({ code: "INCENTIVE", calculationType: "variable", value: 5000, isRecurring: false })]);
  assert.equal(result.totals.monthlyGrossEstimate, 10000);
});

test("formula placeholders and unresolved percentages return warnings", () => {
  const result = calculateSalaryTemplateSummary([component(), component({ code: "EMPLOYEE_PF", category: "deduction", calculationType: "formula_placeholder", value: 0, affectsGross: false, affectsCTC: false }), component({ code: "MISSING_RATE", calculationType: "percentage", value: 0, percentage: 10, percentageBase: "custom", customBaseComponentCodes: ["MISSING"] })]);
  assert.equal(result.warnings.length, 2); assert.match(result.warnings[0], /formula placeholder/);
});

test("salary template permissions use the payroll namespace", () => {
  assert.deepEqual([PERMISSIONS.PAYROLL_SALARY_TEMPLATE_VIEW, PERMISSIONS.PAYROLL_SALARY_TEMPLATE_CREATE, PERMISSIONS.PAYROLL_SALARY_TEMPLATE_UPDATE, PERMISSIONS.PAYROLL_SALARY_TEMPLATE_STATUS_UPDATE], ["payroll.salary_template.view", "payroll.salary_template.create", "payroll.salary_template.update", "payroll.salary_template.status_update"]);
});

test("salary template permissions are exposed in the permission catalog", async () => {
  let payload; await getAllPermissions({}, { json(value) { payload = value; return value; } });
  const keys = payload.modules.find((item) => item.key === "payroll").permissions.map((item) => item.key);
  for (const key of [PERMISSIONS.PAYROLL_SALARY_TEMPLATE_VIEW, PERMISSIONS.PAYROLL_SALARY_TEMPLATE_CREATE, PERMISSIONS.PAYROLL_SALARY_TEMPLATE_UPDATE, PERMISSIONS.PAYROLL_SALARY_TEMPLATE_STATUS_UPDATE]) assert.ok(keys.includes(key));
});

test("salary template permission middleware rejects users without permission", () => {
  const guard = requirePermission(PERMISSIONS.PAYROLL_SALARY_TEMPLATE_VIEW); let called = false;
  assert.throws(() => guard({ user: { role: { name: "Employee", permissions: [] } } }, {}, () => { called = true; }), /insufficient permissions/i); assert.equal(called, false);
});
