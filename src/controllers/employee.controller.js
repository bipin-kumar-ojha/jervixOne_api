import crypto from "crypto";
import mongoose from "mongoose";
import { Employee } from "../models/employee.model.js";
import { User } from "../models/user.model.js";
import { Role } from "../models/role.model.js";
import { Department } from "../models/department.model.js";
import { Designation } from "../models/designation.model.js";
import { Location } from "../models/location.model.js";
import Organization from "../models/organization.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { uploadToCloudinary } from "../utils/cloudinary.util.js";
import cloudinary from "../config/cloudinary.config.js";
import { sendEmail } from "../services/mail.service.js";
import { appendEmployeeCredentials, isGoogleSheetsConfigured } from "../services/googleSheets.service.js";
import { logAudit } from "../services/audit.service.js";
import { PERMISSIONS } from "../constants/permissions.js";

const generateTemporaryPassword = () => crypto.randomBytes(12).toString("base64url");
const org = (req) => req.user.organizationId;
const normalizeId = (value) => value === undefined || value === null || String(value).trim() === "" ? null : String(value).trim();
const normalize = (field, value) => {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (["officialEmail", "personalEmail"].includes(field)) return trimmed.toLowerCase();
  if (["employeeId", "pan", "ifsc"].includes(field)) return trimmed.toUpperCase();
  return trimmed;
};
const isDuplicate = (error) => error?.code === 11000;
const duplicateError = (error) => {
  const field = Object.keys(error?.keyPattern || error?.keyValue || {})
    .find((key) => key !== "organizationId") || "value";
  return new ApiError(409, `${field} already exists`);
};
const cleanupImage = async (publicId, context) => {
  if (!publicId) return;
  await cloudinary.uploader.destroy(publicId).catch((error) => console.error(`Cloudinary cleanup failed (${context}):`, error.message));
};
const permissions = (req) => req.user?.role?.permissions || [];
const can = (req, permission) => req.user?.role?.isSystem || String(req.user?.role?.name).toLowerCase() === "super admin" || permissions(req).includes(permission);

const relations = {
  role: { model: Role, active: false },
  department: { model: Department, active: false },
  designation: { model: Designation, active: false },
  manager: { model: Employee, active: true },
  workLocationId: { model: Location, active: false },
};

const validateRelations = async (values, organizationId, employeeId = null) => {
  for (const [field, config] of Object.entries(relations)) {
    if (values[field] === undefined) continue;
    const id = normalizeId(values[field]);
    values[field] = id;
    if (!id) continue;
    if (!mongoose.Types.ObjectId.isValid(id)) throw new ApiError(400, `Invalid ${field}`);
    if (field === "manager" && employeeId && id === String(employeeId)) throw new ApiError(400, "Employee cannot be their own manager");
    const filter = { _id: id, organizationId };
    if (config.active && field === "manager") filter.status = "active";
    if (!await config.model.exists(filter)) throw new ApiError(400, `${field} was not found in this organization`);
  }
};

const escapeHtml = (value = "") => String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\"/g, "&quot;").replace(/'/g, "&#039;");
const welcomeHtml = ({ name, organizationName, username, password }) => `<div><h2>Your employee account is ready</h2><p>Hello ${escapeHtml(name)},</p><p>${escapeHtml(organizationName)} created your account.</p><p><strong>Email:</strong> ${escapeHtml(username)}</p><p><strong>Temporary password:</strong> ${escapeHtml(password)}</p><p><a href="${escapeHtml(process.env.APP_LOGIN_URL || process.env.FRONTEND_LOGIN_URL || process.env.FRONTEND_URL || "https://one.jervix.com/login")}">Sign in</a> and change your password.</p></div>`;

const writableFields = [
  "name", "personalEmail", "officialEmail", "phone", "dob", "gender", "maritalStatus", "nationality",
  "permanentAddress", "currentAddress", "pan", "aadhaar", "passport", "drivingLicense", "uan", "employeeId",
  "department", "designation", "manager", "role", "dateOfJoining", "employmentType", "workLocationId", "probationPeriod",
  "bankName", "accountNumber", "ifsc", "branchName", "highestQualification", "university", "yearOfPassing", "certifications",
  "previousCompany", "previousDesignation", "previousDuration", "lastDrawnSalary", "reasonForLeaving", "emergencyContactName",
  "emergencyRelationship", "emergencyPhone", "emergencyAddress", "pfDeclaration", "esiForm", "professionalTax", "nomineeDetails",
];
const pickWritable = (body) => Object.fromEntries(writableFields.filter((field) => body[field] !== undefined).map((field) => [field, normalize(field, body[field])]));

const runCreate = async ({ employeeData, userData, useTransaction }) => {
  let employee;
  let user;
  const session = useTransaction ? await mongoose.startSession() : null;
  try {
    const operation = async () => {
      [employee] = await Employee.create([employeeData], session ? { session } : {});
      [user] = await User.create([{ ...userData, employeeId: employee._id }], session ? { session } : {});
    };
    if (session) await session.withTransaction(operation); else await operation();
    return { employee, user };
  } catch (error) {
    if (!session) {
      if (user?._id) await User.deleteOne({ _id: user._id }).catch((cleanupError) => console.error("User rollback failed:", cleanupError.message));
      if (employee?._id) await Employee.deleteOne({ _id: employee._id }).catch((cleanupError) => console.error("Employee rollback failed:", cleanupError.message));
    }
    throw error;
  } finally {
    if (session) await session.endSession();
  }
};
const transactionUnsupported = (error) => /Transaction numbers are only allowed|replica set|mongos/i.test(error?.message || "");

export const createEmployee = asyncHandler(async (req, res) => {
  const organizationId = org(req);
  const values = pickWritable(req.body);
  await validateRelations(values, organizationId);
  const organization = await Organization.findById(organizationId).select("name").lean();
  if (!organization) throw new ApiError(404, "Organization not found");

  const [employeeEmail, employeeCode, existingUser] = await Promise.all([
    Employee.exists({ organizationId, officialEmail: values.officialEmail }),
    Employee.exists({ organizationId, employeeId: values.employeeId }),
    User.exists({ email: values.officialEmail }),
  ]);
  if (employeeEmail) throw new ApiError(409, "An employee with this official email already exists");
  if (employeeCode) throw new ApiError(409, "An employee with this employeeId already exists");
  if (existingUser) throw new ApiError(409, "A user with this official email already exists");

  let profileImage = { url: "", public_id: "" };
  if (req.file) {
    const uploaded = await uploadToCloudinary(req.file.buffer).catch((error) => { throw new ApiError(500, error.message || "Image upload failed"); });
    profileImage = { url: uploaded.secure_url, public_id: uploaded.public_id };
  }
  const temporaryPassword = generateTemporaryPassword();
  const employeeData = { ...values, organizationId, profileImage, payrollEligible: false, salaryStatus: "not_assigned", currentSalaryStructureId: null };
  const userData = { name: values.name, email: values.officialEmail, password: temporaryPassword, role: values.role, organizationId };
  let created;
  try {
    try {
      created = await runCreate({ employeeData, userData, useTransaction: true });
    } catch (error) {
      if (!transactionUnsupported(error)) throw error;
      created = await runCreate({ employeeData, userData, useTransaction: false });
    }
  } catch (error) {
    await cleanupImage(profileImage.public_id, "create failure");
    throw isDuplicate(error) ? duplicateError(error) : error;
  }
  const employee = await created.employee.populate("role", "_id name");
  const emailStatus = { sent: false, to: values.officialEmail };
  const sheetStatus = { saved: false, configured: isGoogleSheetsConfigured() };
  const sheetPromise = sheetStatus.configured ? appendEmployeeCredentials({ organizationName: organization.name, employeeId: values.employeeId, employeeName: values.name, username: values.officialEmail, temporaryPassword, roleName: employee.role?.name }) : Promise.resolve();
  const emailPromise = sendEmail({ to: values.officialEmail, fromName: organization.name, subject: `${organization.name} - Your employee account details`, html: welcomeHtml({ name: values.name, organizationName: organization.name, username: values.officialEmail, password: temporaryPassword }) });
  const [sheetResult, emailResult] = await Promise.allSettled([sheetPromise, emailPromise]);
  if (sheetStatus.configured && sheetResult.status === "fulfilled") sheetStatus.saved = true;
  else sheetStatus.error = sheetStatus.configured ? sheetResult.reason?.message : "Google Sheets credential storage is not configured";
  if (emailResult.status === "fulfilled") emailStatus.sent = true; else emailStatus.error = emailResult.reason?.message;
  await logAudit({ userId: req.user._id, organizationId, action: "employee.created", resource: "Employee", resourceId: employee._id, metadata: { changedFields: writableFields.filter((field) => values[field] !== undefined) }, req });
  res.status(201).json({ success: true, message: "Employee and user created", data: { employee, account: { id: created.user._id, name: created.user.name, email: created.user.email, role: employee.role?.name, credentialsSentTo: emailStatus.sent ? values.officialEmail : null, emailStatus, sheetStatus } } });
});

const linkedUserFor = (employee, organizationId) => User.findOne({ organizationId, $or: [{ employeeId: employee._id }, { employeeId: null, email: employee.officialEmail }] });

export const updateEmployee = asyncHandler(async (req, res) => {
  const organizationId = org(req);
  const employee = await Employee.findOne({ _id: req.params.id, organizationId });
  if (!employee) throw new ApiError(404, "Employee not found");
  const values = pickWritable(req.body);
  if (values.role !== undefined && !can(req, PERMISSIONS.ROLES_UPDATE)) throw new ApiError(403, "Role changes require roles.update permission");
  await validateRelations(values, organizationId, employee._id);
  if (values.officialEmail && values.officialEmail !== employee.officialEmail) {
    const [duplicateEmployee, duplicateUser] = await Promise.all([Employee.exists({ organizationId, officialEmail: values.officialEmail, _id: { $ne: employee._id } }), User.exists({ email: values.officialEmail, employeeId: { $ne: employee._id } })]);
    if (duplicateEmployee || duplicateUser) throw new ApiError(409, "officialEmail already exists");
  }
  if (values.employeeId && values.employeeId !== employee.employeeId && await Employee.exists({ organizationId, employeeId: values.employeeId, _id: { $ne: employee._id } })) throw new ApiError(409, "employeeId already exists");

  const oldImage = employee.profileImage?.toObject?.() || employee.profileImage;
  let newImage = null;
  if (req.file) {
    const uploaded = await uploadToCloudinary(req.file.buffer).catch((error) => { throw new ApiError(500, error.message || "Image upload failed"); });
    newImage = { url: uploaded.secure_url, public_id: uploaded.public_id };
  }
  const changedFields = Object.keys(values).filter((field) => String(employee[field] ?? "") !== String(values[field] ?? ""));
  if (newImage) changedFields.push("profileImage");
  const linkedUser = await linkedUserFor(employee, organizationId);
  const persist = async (session = null) => {
    Object.assign(employee, values, newImage ? { profileImage: newImage } : {});
    await employee.save(session ? { session } : {});
    if (linkedUser) {
      linkedUser.employeeId = employee._id;
      if (values.officialEmail !== undefined) linkedUser.email = values.officialEmail;
      if (values.role !== undefined) linkedUser.role = values.role;
      if (values.name !== undefined) linkedUser.name = values.name;
      await linkedUser.save(session ? { session } : {});
    }
  };
  const session = await mongoose.startSession();
  try {
    try { await session.withTransaction(() => persist(session)); }
    catch (error) { if (!transactionUnsupported(error)) throw error; await persist(); }
  } catch (error) {
    await cleanupImage(newImage?.public_id, "failed image replacement");
    throw isDuplicate(error) ? duplicateError(error) : error;
  } finally { await session.endSession(); }
  await cleanupImage(newImage ? oldImage?.public_id : null, "old image replacement");
  await logAudit({ userId: req.user._id, organizationId, action: "employee.updated", resource: "Employee", resourceId: employee._id, metadata: { changedFields }, req });
  const specificActions = { officialEmail: "employee.official_email_changed", role: "employee.role_changed", manager: "employee.manager_changed", profileImage: "employee.profile_image_changed" };
  for (const field of changedFields) if (specificActions[field]) await logAudit({ userId: req.user._id, organizationId, action: specificActions[field], resource: "Employee", resourceId: employee._id, metadata: { changedFields: [field] }, req });
  res.json({ success: true, message: "Employee updated", data: employee });
});

const LIST_FIELDS = "employeeId name officialEmail phone department designation manager role employmentType dateOfJoining workLocationId profileImage status salaryStatus payrollEligible currentSalaryStructureId createdAt";
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
export const getEmployees = asyncHandler(async (req, res) => {
  const filter = { organizationId: org(req) };
  for (const field of ["department", "designation", "manager", "employmentType", "status", "salaryStatus"]) if (req.query[field]) filter[field] = req.query[field];
  if (req.query.payrollEligible !== undefined) filter.payrollEligible = req.query.payrollEligible === "true";
  if (req.query.search) { const search = new RegExp(escapeRegex(req.query.search), "i"); filter.$or = [{ name: search }, { officialEmail: search }, { employeeId: search }]; }
  const sortFields = new Set(["createdAt", "name", "employeeId", "dateOfJoining", "status"]);
  const sortBy = sortFields.has(req.query.sortBy) ? req.query.sortBy : "createdAt";
  let query = Employee.find(filter).select(LIST_FIELDS).populate("department", "name").populate("designation", "name").populate("role", "_id name").populate("manager", "_id name").populate("workLocationId", "name").sort({ [sortBy]: req.query.sortOrder === "asc" ? 1 : -1 });
  let pagination;
  if (req.query.page !== undefined || req.query.limit !== undefined) {
    const page = Number(req.query.page || 1), limit = Number(req.query.limit || 25);
    const total = await Employee.countDocuments(filter); query = query.skip((page - 1) * limit).limit(limit);
    pagination = { page, limit, total, pages: Math.ceil(total / limit) };
  }
  const data = await query.lean();
  res.json({ success: true, data, ...(pagination && { pagination }) });
});

const mask = (value, visible = 4) => value ? `${"*".repeat(Math.max(0, String(value).length - visible))}${String(value).slice(-visible)}` : value;
export const getEmployeeById = asyncHandler(async (req, res) => {
  const employee = await Employee.findOne({ _id: req.params.id, organizationId: org(req) }).populate("department", "name").populate("designation", "name").populate("role", "_id name").populate("manager", "_id name").populate("workLocationId", "name").lean();
  if (!employee) throw new ApiError(404, "Employee not found");
  delete employee.salary; delete employee.salaryStructure;
  if (!can(req, PERMISSIONS.EMPLOYEE_VIEW_SENSITIVE)) {
    employee.aadhaar = mask(employee.aadhaar); employee.pan = mask(employee.pan, 3); employee.accountNumber = mask(employee.accountNumber); employee.personalEmail = undefined; employee.permanentAddress = undefined; employee.currentAddress = undefined;
  }
  res.json({ success: true, data: employee });
});

const setStatus = async (req, status, reason) => {
  const organizationId = org(req);
  const employee = await Employee.findOne({ _id: req.params.id, organizationId });
  if (!employee) throw new ApiError(404, "Employee not found");
  const linkedUser = await linkedUserFor(employee, organizationId);
  const nextTokenVersion = linkedUser ? linkedUser.tokenVersion + (status === "inactive" ? 1 : 0) : null;
  const persist = async (session = null) => {
    employee.status = status;
    employee.deactivatedAt = status === "inactive" ? new Date() : null;
    employee.deactivatedBy = status === "inactive" ? req.user._id : null;
    employee.deactivationReason = status === "inactive" ? (reason || null) : null;
    await employee.save(session ? { session } : {});
    if (linkedUser) { linkedUser.employeeId = employee._id; linkedUser.isActive = status === "active"; linkedUser.tokenVersion = nextTokenVersion; await linkedUser.save(session ? { session } : {}); }
  };
  const session = await mongoose.startSession();
  try {
    try { await session.withTransaction(() => persist(session)); }
    catch (error) { if (!transactionUnsupported(error)) throw error; await persist(); }
  } finally { await session.endSession(); }
  await logAudit({ userId: req.user._id, organizationId, action: status === "active" ? "employee.activated" : "employee.deactivated", resource: "Employee", resourceId: employee._id, metadata: { changedFields: ["status", "deactivatedAt", "deactivatedBy", "deactivationReason"] }, req });
  return employee;
};

export const updateEmployeeStatus = asyncHandler(async (req, res) => {
  const employee = await setStatus(req, req.body.status, req.body.reason);
  res.json({ success: true, message: `Employee ${req.body.status === "active" ? "activated" : "deactivated"}`, data: employee });
});

export const deleteEmployee = asyncHandler(async (req, res) => {
  const employee = await setStatus(req, "inactive", req.body?.reason);
  res.json({ success: true, message: "Employee deactivated", data: employee });
});
