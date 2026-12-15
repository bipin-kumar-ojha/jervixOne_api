import assert from "node:assert/strict";
import test from "node:test";
import { SalaryComponent } from "../src/models/salaryComponent.model.js";
import { assertSalaryComponentRules, normalizeComponentCode, resolveSalaryComponentDefaults } from "../src/utils/payroll.utils.js";
import { PERMISSIONS } from "../src/constants/permissions.js";
import { getAllPermissions } from "../src/controllers/permission.controller.js";

test("salary component schema has tenant-safe unique and query indexes", () => {
  const indexes = SalaryComponent.schema.indexes();
  assert.ok(indexes.some(([keys, options]) => options.unique && keys.organizationId === 1 && keys.code === 1));
  assert.ok(indexes.some(([keys]) => keys.organizationId === 1 && keys.category === 1 && keys.status === 1));
  assert.ok(indexes.some(([keys]) => keys.organizationId === 1 && keys.attendanceLinkType === 1));
});

test("fixed earning defaults and code normalization are deterministic", () => {
  const value = resolveSalaryComponentDefaults({ category: "earning", calculationType: "fixed", percentage: 25 });
  assert.equal(normalizeComponentCode(" basic_salary "), "BASIC_SALARY");
  assert.deepEqual([value.affectsGross, value.affectsNetPay, value.affectsCTC], [true, true, true]);
  assert.equal(value.percentage, 0); assert.equal(value.isProratable, true);
  assert.doesNotThrow(() => assertSalaryComponentRules(value));
});

test("category defaults protect deductions and employer contributions", () => {
  const deduction = resolveSalaryComponentDefaults({ category: "deduction", calculationType: "variable" });
  const employer = resolveSalaryComponentDefaults({ category: "employer_contribution", calculationType: "fixed", affectsNetPay: true });
  assert.deepEqual([deduction.affectsGross, deduction.affectsNetPay, deduction.affectsCTC], [false, true, false]);
  assert.deepEqual([employer.affectsGross, employer.affectsNetPay, employer.affectsCTC], [false, false, true]);
});

test("percentage components require a valid percentage and base", () => {
  assert.throws(() => assertSalaryComponentRules(resolveSalaryComponentDefaults({ category: "earning", calculationType: "percentage", percentage: 10 })), /base is required/i);
  assert.throws(() => assertSalaryComponentRules(resolveSalaryComponentDefaults({ category: "earning", calculationType: "percentage", percentage: 101, percentageBase: "basic" })), /at most 100/i);
  assert.doesNotThrow(() => assertSalaryComponentRules(resolveSalaryComponentDefaults({ category: "earning", calculationType: "percentage", percentage: 40, percentageBase: "basic" })));
});

test("custom base, statutory, and attendance state is normalized and validated", () => {
  assert.throws(() => assertSalaryComponentRules(resolveSalaryComponentDefaults({ category: "earning", calculationType: "percentage", percentage: 10, percentageBase: "custom" })), /custom base/i);
  const statutory = resolveSalaryComponentDefaults({ category: "deduction", calculationType: "variable", isStatutory: false, statutoryType: "pf" });
  assert.equal(statutory.statutoryType, "none");
  const linked = resolveSalaryComponentDefaults({ category: "deduction", calculationType: "variable", attendanceLinkType: "loss_of_pay" });
  assert.equal(linked.isAttendanceLinked, true);
});

test("salary component permissions use the payroll namespace", () => {
  assert.deepEqual([PERMISSIONS.PAYROLL_SALARY_COMPONENT_VIEW, PERMISSIONS.PAYROLL_SALARY_COMPONENT_CREATE, PERMISSIONS.PAYROLL_SALARY_COMPONENT_UPDATE, PERMISSIONS.PAYROLL_SALARY_COMPONENT_STATUS_UPDATE, PERMISSIONS.PAYROLL_SALARY_COMPONENT_SETUP], ["payroll.salary_component.view", "payroll.salary_component.create", "payroll.salary_component.update", "payroll.salary_component.status_update", "payroll.salary_component.setup"]);
});

test("salary component permissions are exposed in the permission catalog", async () => {
  let payload;
  await getAllPermissions({}, { json(value) { payload = value; return value; } });
  const payroll = payload.modules.find((module) => module.key === "payroll");
  assert.ok(payroll);
  assert.deepEqual(payroll.permissions.map((permission) => permission.key), ["payroll.salary_component.view", "payroll.salary_component.create", "payroll.salary_component.update", "payroll.salary_component.status_update", "payroll.salary_component.setup", "payroll.salary_template.view", "payroll.salary_template.create", "payroll.salary_template.update", "payroll.salary_template.status_update"]);
});
