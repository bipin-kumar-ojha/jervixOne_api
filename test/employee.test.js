import test from "node:test";
import assert from "node:assert/strict";
import { Employee } from "../src/models/employee.model.js";
import { User } from "../src/models/user.model.js";
import { PERMISSIONS } from "../src/constants/permissions.js";

test("employee schema owns payroll status but not salary amounts", () => {
  assert.equal(Employee.schema.path("salary"), undefined);
  assert.equal(Employee.schema.path("salaryStructure"), undefined);
  assert.equal(Employee.schema.path("payrollEligible").defaultValue, false);
  assert.equal(Employee.schema.path("salaryStatus").defaultValue, "not_assigned");
  assert.equal(Employee.schema.path("currentSalaryStructureId").options.ref, "EmployeeSalaryStructure");
});

test("employee identity indexes are tenant-scoped and unique", () => {
  const indexes = Employee.schema.indexes();
  const unique = (field) => indexes.some(([keys, options]) => keys.organizationId === 1 && keys[field] === 1 && options.unique);
  assert.equal(unique("officialEmail"), true);
  assert.equal(unique("employeeId"), true);
});

test("employee fields normalize identity and validate non-negative values", () => {
  assert.equal(Employee.schema.path("employeeId").options.required, true);
  assert.equal(Employee.schema.path("employeeId").options.uppercase, true);
  assert.equal(Employee.schema.path("pan").options.uppercase, true);
  assert.equal(Employee.schema.path("ifsc").options.uppercase, true);
  assert.equal(Employee.schema.path("probationPeriod").options.min, 0);
  assert.equal(Employee.schema.path("lastDrawnSalary").options.min, 0);
});

test("users can link to employees without requiring the relationship", () => {
  assert.equal(User.schema.path("employeeId").options.ref, "Employee");
  assert.notEqual(User.schema.path("employeeId").options.required, true);
});

test("employee status and sensitive-view permissions are registered", () => {
  assert.equal(PERMISSIONS.EMPLOYEE_STATUS_UPDATE, "employee.status.update");
  assert.equal(PERMISSIONS.EMPLOYEE_VIEW_SENSITIVE, "employee.view.sensitive");
});
