import { EmployeeLeaveBalance } from "../models/employeeLeaveBalance.model.js";
import { LeaveTransaction } from "../models/leaveTransaction.model.js";
import { ApiError } from "../utils/ApiError.js";
export const calculateAvailableBalance = (b) => Number(b.openingBalance) + Number(b.credited) + Number(b.adjusted) - Number(b.used) - Number(b.pending) - Number(b.expired);
const options = (session) => session ? { session } : {};
export const serializeBalance = (b) => ({ id: String(b._id), employee: b.employeeId?._id ? { id: String(b.employeeId._id), name: b.employeeId.name, employeeId: b.employeeId.employeeId, department: b.employeeId.department } : undefined, leaveType: b.leaveTypeId, policyId: b.policyId, year: b.year, openingBalance: b.openingBalance, credited: b.credited, used: b.used, pending: b.pending, adjusted: b.adjusted, expired: b.expired, available: calculateAvailableBalance(b) });
export const getEmployeeBalances = async (organizationId, employeeId, year) => (await EmployeeLeaveBalance.find({ organizationId, employeeId, year }).populate("leaveTypeId", "name code color isPaid")).map(serializeBalance);
export const getBalanceForLeaveType = (organizationId, employeeId, leaveTypeId, year, session) => EmployeeLeaveBalance.findOne({ organizationId, employeeId, leaveTypeId, year }, null, options(session));
export const initializeEmployeeBalances = async ({ organizationId, employees, policy, year, userId, session }) => {
  for (const employee of employees) for (const rule of policy.rules) {
    const result = await EmployeeLeaveBalance.updateOne({ organizationId, employeeId: employee._id, leaveTypeId: rule.leaveTypeId, year }, { $setOnInsert: { organizationId, employeeId: employee._id, leaveTypeId: rule.leaveTypeId, policyId: policy._id, year, openingBalance: rule.openingBalance, credited: rule.annualEntitlement } }, { upsert: true, ...options(session) });
    if (result.upsertedCount && rule.annualEntitlement > 0) await LeaveTransaction.create([{ organizationId, employeeId: employee._id, leaveTypeId: rule.leaveTypeId, employeeLeaveBalanceId: result.upsertedId, transactionType: "credit", days: rule.annualEntitlement, balanceBefore: rule.openingBalance, balanceAfter: rule.openingBalance + rule.annualEntitlement, reason: "Initial annual entitlement", createdBy: userId }], options(session));
  }
};
const mutate = async ({ organizationId, employeeId, leaveTypeId, year, field, amount, type, reason, userId, leaveRequestId, session, allowNegative = false }) => {
  const balance = await getBalanceForLeaveType(organizationId, employeeId, leaveTypeId, year, session); if (!balance) throw new ApiError(409, "Leave balance is not initialized"); const before = calculateAvailableBalance(balance); balance[field] = Number(balance[field]) + amount; const after = calculateAvailableBalance(balance); if (!allowNegative && after < 0) throw new ApiError(409, "Insufficient leave balance"); await balance.save(options(session));
  await LeaveTransaction.create([{ organizationId, employeeId, leaveTypeId, leaveRequestId, employeeLeaveBalanceId: balance._id, transactionType: type, days: Math.abs(amount), balanceBefore: before, balanceAfter: after, reason, createdBy: userId }], options(session)); return balance;
};
export const reservePendingBalance = (p) => mutate({ ...p, field: "pending", amount: p.days, type: "pending_reserve", reason: p.reason || "Leave submitted" });
export const releasePendingBalance = (p) => mutate({ ...p, field: "pending", amount: -p.days, type: "pending_release", reason: p.reason || "Pending leave released", allowNegative: true });
export const convertPendingToUsed = async (p) => { await releasePendingBalance(p); return mutate({ ...p, field: "used", amount: p.days, type: "debit", reason: p.reason || "Leave approved", allowNegative: p.allowNegative }); };
export const reverseUsedBalance = (p) => mutate({ ...p, field: "used", amount: -p.days, type: "reversal", reason: p.reason || "Approved leave cancelled", allowNegative: true });
export const adjustBalance = (p) => mutate({ ...p, field: "adjusted", amount: p.days, type: "adjustment", reason: p.reason, allowNegative: p.allowNegative });
