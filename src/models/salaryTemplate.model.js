import mongoose from "mongoose";
import { SALARY_COMPONENT_ATTENDANCE_LINK_TYPES, SALARY_COMPONENT_CALCULATION_TYPES, SALARY_COMPONENT_CATEGORIES, SALARY_COMPONENT_CODE_PATTERN, SALARY_COMPONENT_PERCENTAGE_BASES, SALARY_COMPONENT_STATUTORY_TYPES, SALARY_TEMPLATE_CODE_PATTERN, SALARY_TEMPLATE_STATUSES } from "../constants/payroll.constants.js";

const componentSchema = new mongoose.Schema({
  componentId: { type: mongoose.Schema.Types.ObjectId, ref: "SalaryComponent", required: true },
  code: { type: String, required: true, trim: true, uppercase: true, match: SALARY_COMPONENT_CODE_PATTERN },
  name: { type: String, required: true, trim: true },
  category: { type: String, enum: SALARY_COMPONENT_CATEGORIES, required: true },
  calculationType: { type: String, enum: SALARY_COMPONENT_CALCULATION_TYPES, required: true },
  value: { type: Number, min: 0, default: 0 },
  percentage: { type: Number, min: 0, max: 100, default: 0 },
  percentageBase: { type: String, enum: SALARY_COMPONENT_PERCENTAGE_BASES, default: "none" },
  customBaseComponentCodes: [{ type: String, trim: true, uppercase: true, match: SALARY_COMPONENT_CODE_PATTERN }],
  isRecurring: { type: Boolean, default: true }, isProratable: { type: Boolean, default: false },
  isTaxable: { type: Boolean, default: false }, affectsGross: { type: Boolean, default: false },
  affectsNetPay: { type: Boolean, default: false }, affectsCTC: { type: Boolean, default: false },
  isVisibleOnPayslip: { type: Boolean, default: true }, displayOrder: { type: Number, min: 0, default: 0 },
  isStatutory: { type: Boolean, default: false }, statutoryType: { type: String, enum: SALARY_COMPONENT_STATUTORY_TYPES, default: "none" },
  isAttendanceLinked: { type: Boolean, default: false }, attendanceLinkType: { type: String, enum: SALARY_COMPONENT_ATTENDANCE_LINK_TYPES, default: "none" },
}, { _id: false });

const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 40, match: SALARY_TEMPLATE_CODE_PATTERN },
  description: { type: String, trim: true, maxlength: 500, default: "" },
  components: { type: [componentSchema], required: true, validate: [(v) => v.length > 0, "At least one component is required."] },
  monthlyFixedEarnings: { type: Number, min: 0, default: 0 }, monthlyFixedDeductions: { type: Number, min: 0, default: 0 },
  monthlyEmployerContributions: { type: Number, min: 0, default: 0 }, monthlyGrossEstimate: { type: Number, min: 0, default: 0 },
  monthlyCTCEstimate: { type: Number, min: 0, default: 0 }, annualGrossEstimate: { type: Number, min: 0, default: 0 }, annualCTCEstimate: { type: Number, min: 0, default: 0 },
  status: { type: String, enum: SALARY_TEMPLATE_STATUSES, default: "active" }, isSystemDefined: { type: Boolean, default: false },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  deactivatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, deactivatedAt: { type: Date, default: null },
  deactivationReason: { type: String, trim: true, maxlength: 500, default: null },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ organizationId: 1, code: 1 }, { unique: true });
schema.index({ organizationId: 1, status: 1 });
schema.index({ organizationId: 1, name: 1 });
schema.index({ organizationId: 1, createdAt: 1 });
schema.index({ organizationId: 1, status: 1, name: 1 });

export const SalaryTemplate = mongoose.model("SalaryTemplate", schema);
