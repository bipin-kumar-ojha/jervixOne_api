import mongoose from "mongoose";
import { SALARY_COMPONENT_ATTENDANCE_LINK_TYPES, SALARY_COMPONENT_CALCULATION_TYPES, SALARY_COMPONENT_CATEGORIES, SALARY_COMPONENT_CODE_PATTERN, SALARY_COMPONENT_PERCENTAGE_BASES, SALARY_COMPONENT_STATUSES, SALARY_COMPONENT_STATUTORY_TYPES } from "../constants/payroll.constants.js";

const schema = new mongoose.Schema({
  organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
  code: { type: String, required: true, trim: true, uppercase: true, maxlength: 30, match: SALARY_COMPONENT_CODE_PATTERN },
  description: { type: String, trim: true, maxlength: 500, default: "" },
  category: { type: String, enum: SALARY_COMPONENT_CATEGORIES, required: true },
  calculationType: { type: String, enum: SALARY_COMPONENT_CALCULATION_TYPES, required: true },
  defaultValue: { type: Number, min: 0, default: 0 },
  percentage: { type: Number, min: 0, max: 100, default: 0 },
  percentageBase: { type: String, enum: SALARY_COMPONENT_PERCENTAGE_BASES, default: "none" },
  customBaseComponentCodes: [{ type: String, trim: true, uppercase: true, maxlength: 30, match: SALARY_COMPONENT_CODE_PATTERN }],
  isTaxable: { type: Boolean, default: false }, isStatutory: { type: Boolean, default: false },
  statutoryType: { type: String, enum: SALARY_COMPONENT_STATUTORY_TYPES, default: "none" },
  affectsGross: { type: Boolean }, affectsNetPay: { type: Boolean }, affectsCTC: { type: Boolean },
  isProratable: { type: Boolean }, isAttendanceLinked: { type: Boolean, default: false },
  attendanceLinkType: { type: String, enum: SALARY_COMPONENT_ATTENDANCE_LINK_TYPES, default: "none" },
  isRecurring: { type: Boolean, default: true }, isVisibleOnPayslip: { type: Boolean, default: true },
  displayOrder: { type: Number, min: 0, default: 0 }, status: { type: String, enum: SALARY_COMPONENT_STATUSES, default: "active" },
  isSystemDefined: { type: Boolean, default: false }, isEditable: { type: Boolean, default: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true }, updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  deactivatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }, deactivatedAt: { type: Date, default: null },
  deactivationReason: { type: String, trim: true, maxlength: 500, default: null },
}, { timestamps: true, optimisticConcurrency: true });

schema.index({ organizationId: 1, code: 1 }, { unique: true });
schema.index({ organizationId: 1, category: 1, status: 1 });
schema.index({ organizationId: 1, status: 1, displayOrder: 1 });
schema.index({ organizationId: 1, isSystemDefined: 1 });
schema.index({ organizationId: 1, attendanceLinkType: 1, status: 1 });

export const SalaryComponent = mongoose.model("SalaryComponent", schema);

