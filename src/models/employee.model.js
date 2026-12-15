import mongoose from "mongoose";

const employeeSchema = new mongoose.Schema(
  {
    // 1. Basic Details
    name: { type: String, required: true, trim: true },
    personalEmail: { type: String, required: true, lowercase: true, trim: true },
    officialEmail: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    dob: { type: String, required: true, trim: true },
    gender: { type: String, enum: ["male", "female", "other"], required: true },
    maritalStatus: { type: String, enum: ["single", "married", "divorced", "widowed"] },
    nationality: { type: String, trim: true },

    // 2. Address
    permanentAddress: { type: String, required: true },
    currentAddress: { type: String },

    // 3. Legal & Payroll Compliance
    pan: { type: String, required: true, trim: true, uppercase: true },
    aadhaar: { type: String, required: true, trim: true },
    passport: { type: String, trim: true },
    drivingLicense: { type: String, trim: true },
    uan: { type: String, trim: true },
    employeeId: { type: String, required: true, trim: true, uppercase: true },

    // 4. Job Details
    department: { type: mongoose.Schema.Types.ObjectId, ref: "Department", default: null },
    designation: { type: mongoose.Schema.Types.ObjectId, ref: "Designation", default: null },
    manager: { type: mongoose.Schema.Types.ObjectId, ref: "Employee", default: null },
    role: { type: mongoose.Schema.Types.ObjectId, ref: "Role", required: true },
    dateOfJoining: { type: String, required: true },
    employmentType: { type: String, enum: ["full-time", "contract", "intern"], required: true },
    workLocationId: { type: mongoose.Schema.Types.ObjectId, ref: "Location", default: null },
    probationPeriod: { type: Number, min: 0 },

    // Payroll owns changes to these status/reference fields. Salary amounts live outside Employee.
    payrollEligible: { type: Boolean, default: false },
    salaryStatus: {
      type: String,
      enum: ["not_assigned", "active", "on_hold"],
      default: "not_assigned",
    },
    currentSalaryStructureId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "EmployeeSalaryStructure",
      default: null,
    },

    // 5. Bank Details
    bankName: { type: String, trim: true },
    accountNumber: { type: String, trim: true },
    ifsc: { type: String, trim: true, uppercase: true },
    branchName: { type: String, trim: true },

    // 6. Educational Details
    highestQualification: { type: String, trim: true },
    university: { type: String, trim: true },
    yearOfPassing: { type: Number, min: 1900, max: 2200 },
    certifications: { type: String },

    // 7. Previous Employment Details
    previousCompany: { type: String, trim: true },
    previousDesignation: { type: String, trim: true },
    previousDuration: { type: String, trim: true },
    lastDrawnSalary: { type: Number, min: 0 },
    reasonForLeaving: { type: String },

    // 8. Emergency Contact Information
    emergencyContactName: { type: String, trim: true },
    emergencyRelationship: { type: String, trim: true },
    emergencyPhone: { type: String, trim: true },
    emergencyAddress: { type: String },

    // 9. Statutory & Compliance Forms (India)
    pfDeclaration: { type: String, trim: true },
    esiForm: { type: String, trim: true },
    professionalTax: { type: String, trim: true },
    nomineeDetails: { type: String },

    // 10. Profile Image
    profileImage: {
      url: { type: String, default: "" },
      public_id: { type: String, default: "" },
    },

    // Organization & Status
    organizationId: { type: mongoose.Schema.Types.ObjectId, ref: "Organization", required: true, index: true },
    status: { type: String, enum: ["active", "inactive"], default: "active" },
    deactivatedAt: { type: Date, default: null },
    deactivatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    deactivationReason: { type: String, trim: true, default: null },
  },
  { timestamps: true },
);

employeeSchema.index({ organizationId: 1, officialEmail: 1 }, { unique: true });
employeeSchema.index({ organizationId: 1, employeeId: 1 }, { unique: true });
employeeSchema.index({ organizationId: 1, createdAt: -1 });
employeeSchema.index({ organizationId: 1, department: 1 });
employeeSchema.index({ organizationId: 1, designation: 1 });
employeeSchema.index({ organizationId: 1, manager: 1 });
employeeSchema.index({ organizationId: 1, status: 1 });
employeeSchema.index({ organizationId: 1, salaryStatus: 1 });

export const Employee = mongoose.model("Employee", employeeSchema);
