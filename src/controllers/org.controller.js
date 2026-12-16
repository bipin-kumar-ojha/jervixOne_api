import Organization from "../models/organization.model.js";
import "../models/location.model.js";
import { User } from "../models/user.model.js";
import { Role } from "../models/role.model.js"; // adjust path to your Role model
import { PERMISSIONS } from "../constants/permissions.js";
import { generateOrgCode, generateActivationCode } from "../utils/generateOrgCode.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { logAudit } from "../services/audit.service.js";
import { welcomeTemplate } from "../utils/welcome.template.js";
import { sendEmail } from "../services/mail.service.js";
import { newOrgNotificationTemplate } from "../utils/newOrgNotification.template.js";
import { OrganizationSubscription } from "../models/internal/organizationSubscription.model.js";
import { provisionFreeSubscription } from "../services/internal/freeSubscription.service.js";
import { isValidMobileNumber, normalizeMobileNumber } from "../utils/mobile.util.js";

const defaultRoles = [
  {
    name: "Super Admin",
    description: "Full access to all modules",
    permissions: [],
    isSystem: true,
  },
  {
    name: "Admin",
    description: "Manage organization users, roles, employees, and settings",
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.USERS_VIEW,
      PERMISSIONS.USERS_CREATE,
      PERMISSIONS.USERS_UPDATE,
      PERMISSIONS.ROLES_VIEW,
      PERMISSIONS.ROLES_CREATE,
      PERMISSIONS.ROLES_UPDATE,
      PERMISSIONS.SETTINGS_VIEW,
      PERMISSIONS.EMPLOYEE_VIEW,
      PERMISSIONS.EMPLOYEE_CREATE,
      PERMISSIONS.EMPLOYEE_UPDATE,
      PERMISSIONS.ORG_HIERARCHY_VIEW,
      PERMISSIONS.DEPARTMENTS_VIEW,
      PERMISSIONS.DEPARTMENTS_CREATE,
      PERMISSIONS.DESIGNATION_VIEW,
      PERMISSIONS.DESIGNATION_CREATE,
      PERMISSIONS.INVITATIONS_VIEW,
      PERMISSIONS.PROJECTS_VIEW,
      PERMISSIONS.PROJECTS_CREATE,
      PERMISSIONS.PROJECTS_ASSIGN,
      PERMISSIONS.TASK_MANAGEMENT_VIEW,
      PERMISSIONS.TASK_ASSIGNMENTS_VIEW,
      PERMISSIONS.TEAMS_VIEW,
      PERMISSIONS.TEAMS_CREATE,
      PERMISSIONS.AUDIT_VIEW,
      PERMISSIONS.ACTIVITY_LOGS_VIEW,
      ...Object.values(PERMISSIONS).filter((permission) => permission.startsWith("attendance.")),
      ...Object.values(PERMISSIONS).filter((permission) => permission.startsWith("leave.")),
      PERMISSIONS.HOLIDAYS_VIEW,
      PERMISSIONS.HOLIDAYS_CREATE,
      PERMISSIONS.HOLIDAYS_UPDATE,
      PERMISSIONS.HOLIDAYS_DELETE,
      ...Object.values(PERMISSIONS).filter((permission) => permission.startsWith("companyProfile.") || permission.startsWith("locations.")),
    ],
  },
  {
    name: "Manager",
    description: "Manage teams, projects, and employee visibility",
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.EMPLOYEE_VIEW,
      PERMISSIONS.DEPARTMENTS_VIEW,
      PERMISSIONS.DESIGNATION_VIEW,
      PERMISSIONS.PROJECTS_VIEW,
      PERMISSIONS.PROJECTS_CREATE,
      PERMISSIONS.PROJECTS_UPDATE,
      PERMISSIONS.PROJECTS_ASSIGN,
      PERMISSIONS.TASK_MANAGEMENT_VIEW,
      PERMISSIONS.TASK_ASSIGNMENTS_VIEW,
      PERMISSIONS.TEAMS_VIEW,
      PERMISSIONS.HOLIDAYS_VIEW,
      PERMISSIONS.COMPANY_PROFILE_VIEW,
      PERMISSIONS.LOCATIONS_VIEW,
      PERMISSIONS.TEAMS_CREATE,
      PERMISSIONS.TEAMS_UPDATE,
      PERMISSIONS.ATTENDANCE_VIEW,
      PERMISSIONS.ATTENDANCE_APPROVE,
      PERMISSIONS.ATTENDANCE_REJECT,
      PERMISSIONS.ATTENDANCE_SETTINGS_VIEW,
      PERMISSIONS.LEAVE_VIEW_TEAM,
      PERMISSIONS.LEAVE_APPROVE,
      PERMISSIONS.LEAVE_REJECT,
      PERMISSIONS.LEAVE_TYPE_VIEW,
      PERMISSIONS.LEAVE_POLICY_VIEW,
      PERMISSIONS.LEAVE_BALANCE_VIEW,
      PERMISSIONS.LEAVE_SETTINGS_VIEW,
    ],
  },
  {
    name: "Employee",
    description: "Basic employee access",
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.EMPLOYEE_VIEW,
      PERMISSIONS.PROJECTS_VIEW,
      PERMISSIONS.TASK_MANAGEMENT_VIEW,
      PERMISSIONS.TASK_ASSIGNMENTS_VIEW,
      PERMISSIONS.TEAMS_VIEW,
      PERMISSIONS.HOLIDAYS_VIEW,
      PERMISSIONS.COMPANY_PROFILE_VIEW,
      PERMISSIONS.LOCATIONS_VIEW,
      PERMISSIONS.ATTENDANCE_VIEW_OWN,
      PERMISSIONS.ATTENDANCE_CHECKIN,
      PERMISSIONS.ATTENDANCE_CHECKOUT,
      PERMISSIONS.ATTENDANCE_BREAK,
      PERMISSIONS.ATTENDANCE_REQUEST_CORRECTION,
      PERMISSIONS.ATTENDANCE_SETTINGS_VIEW,
      PERMISSIONS.LEAVE_VIEW_OWN,
      PERMISSIONS.LEAVE_APPLY,
      PERMISSIONS.LEAVE_WITHDRAW,
    ],
  },
  {
    name: "HR",
    description: "Manage employee, department, and designation records",
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.USERS_VIEW,
      PERMISSIONS.EMPLOYEE_VIEW,
      PERMISSIONS.EMPLOYEE_CREATE,
      PERMISSIONS.EMPLOYEE_UPDATE,
      PERMISSIONS.EMPLOYEE_DELETE,
      PERMISSIONS.ORG_HIERARCHY_VIEW,
      PERMISSIONS.DEPARTMENTS_VIEW,
      PERMISSIONS.DEPARTMENTS_CREATE,
      PERMISSIONS.DEPARTMENTS_UPDATE,
      PERMISSIONS.DEPARTMENTS_DELETE,
      PERMISSIONS.DESIGNATION_VIEW,
      PERMISSIONS.DESIGNATION_CREATE,
      PERMISSIONS.DESIGNATION_UPDATE,
      PERMISSIONS.DESIGNATION_DELETE,
      PERMISSIONS.INVITATIONS_VIEW,
      PERMISSIONS.TEAMS_VIEW,
      PERMISSIONS.HOLIDAYS_VIEW,
      PERMISSIONS.HOLIDAYS_CREATE,
      PERMISSIONS.HOLIDAYS_UPDATE,
      PERMISSIONS.HOLIDAYS_DELETE,
      ...Object.values(PERMISSIONS).filter((permission) => permission.startsWith("attendance.")),
      ...Object.values(PERMISSIONS).filter((permission) => permission.startsWith("leave.")),
    ],
  },
];

let roleIndexPromise;

const ensureRoleIndexes = () => {
  if (roleIndexPromise) return roleIndexPromise;

  roleIndexPromise = (async () => {
    const indexes = await Role.collection.indexes();
    const staleNameIndex = indexes.find((index) => {
      return index.name === "name_1"
        && index.unique
        && Object.keys(index.key).length === 1
        && index.key.name === 1;
    });

    if (staleNameIndex) {
      await Role.collection.dropIndex(staleNameIndex.name);
    }

    await Role.collection.createIndex(
      { name: 1, organizationId: 1 },
      { unique: true }
    );
  })().catch((error) => {
    roleIndexPromise = null;
    throw error;
  });

  return roleIndexPromise;
};

export const createDefaultRolesForOrganization = async (organizationId) => {
  await ensureRoleIndexes();

  return Promise.all(defaultRoles.map((role) => {
    return Role.findOneAndUpdate(
      { name: role.name, organizationId },
      {
        $setOnInsert: {
          ...role,
          organizationId,
        },
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      }
    );
  }));
};

// ─────────────────────────────────────────
// POST /api/v1/org/register
// Public route — no auth required
// ─────────────────────────────────────────
export const registerOrganization = asyncHandler(async (req, res) => {
  const { orgName, adminName, adminEmail, adminMobile, adminPassword } = req.body;
  const normalizedEmail = adminEmail.toLowerCase().trim();
  const normalizedMobile = normalizeMobileNumber(adminMobile);

  if (!isValidMobileNumber(adminMobile)) {
    throw new ApiError(
      400,
      "Valid mobile number is required (7 to 15 digits; only digits, spaces, -, (, ), and optional leading + allowed)"
    );
  }

  const [existingByEmail, existingByMobile] = await Promise.all([
    User.findOne({ email: normalizedEmail }).lean(),
    User.findOne({ mobile: normalizedMobile, isDeleted: false }).lean(),
  ]);

  if (existingByEmail) {
    throw new ApiError(409, "An account with this email already exists");
  }

  if (existingByMobile) {
    throw new ApiError(409, "An account with this mobile number already exists");
  }

  // Create org first
  const org = await Organization.create({
    name: orgName.trim(),
    phone: normalizedMobile,
    orgCode: generateOrgCode(),
    activationCode: generateActivationCode(),
    subscriptionStatus: "inactive",
    subscriptionKey: "Free Trial",
    plan: "free",
  });

  // Provision organization-scoped roles before creating the owner account.
  // Activation later promotes the owner from Admin to Super Admin.
  let adminUser;
  try {
    const roles = await createDefaultRolesForOrganization(org._id);
    const adminRole = roles.find(
      (role) => role.name.trim().toLowerCase() === "admin"
    );

    if (!adminRole) {
      throw new ApiError(500, "Failed to configure the organization Admin role");
    }

    adminUser = await User.create({
      name: adminName.trim(),
      email: normalizedEmail,
      mobile: normalizedMobile,
      password: adminPassword,
      role: adminRole._id,
      organizationId: org._id,
      isActive: true,
    });
    await provisionFreeSubscription(org._id);
  } catch (userError) {
    // Clean up all partially provisioned organization data on failure.
    await Promise.all([
      User.deleteMany({ organizationId: org._id }),
      Role.deleteMany({ organizationId: org._id }),
      OrganizationSubscription.deleteMany({ organizationId: org._id }),
      Organization.findByIdAndDelete(org._id),
    ]);

    if (userError?.code === 11000) {
      if (userError?.keyPattern?.mobile || userError?.keyValue?.mobile) {
        throw new ApiError(409, "An account with this mobile number already exists");
      }
      if (userError?.keyPattern?.email || userError?.keyValue?.email) {
        throw new ApiError(409, "An account with this email already exists");
      }
    }

    throw userError;
  }

  // Link owner
  org.ownerId = adminUser._id;
  await org.save();

  sendEmail({
    to: adminUser.email,
    subject: "Welcome to Jervix One! Activate Your Organization",
    html: welcomeTemplate({
      name: adminUser.name,
      orgName: org.name,
    }),
  }).catch((err) => {
    console.error("Email failed:", err.message);
  });

  sendEmail({
      to: "info@jervix.com",
      subject: "New Organization Registered — Jervix",
      html: newOrgNotificationTemplate({
        orgName: org.name,
        adminName: adminUser.name,
        adminEmail: adminUser.email,
        adminMobile: adminUser.mobile,
        orgCode: org.orgCode,
        createdAt: new Date().toLocaleString(),
      }),
    }).catch((err) => {
      console.error("Admin email failed:", err.message);
    });

  await logAudit({
    userId: adminUser._id,
    organizationId: org._id,
    action: "ORG_REGISTERED",
    resource: "Organization",
    metadata: { orgId: org._id, orgName: org.name },
    req,
  });

  res.status(201).json({
    success: true,
    message: "Organization registered. Use your activation code to get started.",
    data: {
      organization: {
        id: org._id,
        name: org.name,
        orgCode: org.orgCode,
        subscriptionStatus: org.subscriptionStatus,
      },
      admin: {
        id: adminUser._id,
        name: adminUser.name,
        email: adminUser.email,
        mobile: adminUser.mobile,
      },
    },
  });
});

// ─────────────────────────────────────────
// POST /api/v1/org/activate
// Protected route — requires login first
// ─────────────────────────────────────────
export const activateOrganization = asyncHandler(async (req, res) => {
  const { code } = req.body;
  const orgId = req.user.organizationId;

  if (!orgId) {
    throw new ApiError(400, "No organization linked to your account");
  }

  const org = await Organization.findById(orgId);

  if (!org) {
    throw new ApiError(404, "Organization not found");
  }

  if (org.subscriptionStatus === "active") {
    const roles = await createDefaultRolesForOrganization(org._id);
    const superAdminRole = roles.find((role) => role.name === "Super Admin");

    if (superAdminRole && org.ownerId) {
      await User.findByIdAndUpdate(org.ownerId, {
        role: superAdminRole._id,
        organizationId: org._id,
      });
    }

    return res.status(200).json({
      success: true,
      message: "Organization is already active",
      data: {
        roles: roles.map((role) => ({
          id: role._id,
          name: role.name,
          permissions: role.permissions,
          isSystem: role.isSystem,
        })),
      },
    });
  }

  if (org.activationCodeUsed) {
    throw new ApiError(400, "Activation code has already been used");
  }

  // Validate code against this specific org
  if (!org.activationCode || org.activationCode.toUpperCase() !== code.trim().toUpperCase()) {
    await logAudit({
      userId: req.user._id,
      organizationId: org._id,
      action: "ACTIVATION_FAILED",
      resource: "Organization",
      metadata: { orgId },
      req,
    });
    throw new ApiError(400, "Invalid activation code");
  }

  // Activate
  org.subscriptionStatus = "active";
  org.activationCodeUsed = true;
  org.activationCode     = null;
  org.expiresAt          = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

  await org.save({ validateBeforeSave: false });

  const roles = await createDefaultRolesForOrganization(org._id);
  const superAdminRole = roles.find((role) => role.name === "Super Admin");

  if (superAdminRole && org.ownerId) {
    await User.findByIdAndUpdate(org.ownerId, {
      role: superAdminRole._id,
      organizationId: org._id,
    });
  }

  await logAudit({
    userId: req.user._id,
    organizationId: org._id,
    action: "ORG_ACTIVATED",
    resource: "Organization",
    metadata: { orgId, defaultRolesCreated: roles.map((role) => role.name) },
    req,
  });

  res.status(200).json({
    success: true,
    message: "Organization activated successfully!",
    data: {
      organization: {
        id: org._id,
        name: org.name,
        plan: org.plan,
        subscriptionKey: org.subscriptionKey,
        subscriptionStatus: org.subscriptionStatus,
        expiresAt: org.expiresAt,
      },
      roles: roles.map((role) => ({
        id: role._id,
        name: role.name,
        permissions: role.permissions,
        isSystem: role.isSystem,
      })),
    },
  });
});

// ─────────────────────────────────────────
// GET /api/v1/org/me
// Get current user's organization details
// ─────────────────────────────────────────
export const getMyOrganization = asyncHandler(async (req, res) => {
  const org = await Organization.findById(req.user.organizationId)
    .populate("ownerId", "name email")
    .lean();

  if (!org) {
    throw new ApiError(404, "Organization not found");
  }

  res.status(200).json({
    success: true,
    data: org,
  });
});

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export const buildOrganizationFilters = (query = {}) => {
  const filter = {};
  const search = typeof query.search === "string" ? query.search.trim() : "";
  const platformStatus = typeof query.platformStatus === "string" ? query.platformStatus.trim().toLowerCase() : "";
  const plan = typeof query.plan === "string" ? query.plan.trim().toLowerCase() : "";
  const subscriptionStatus = typeof query.subscriptionStatus === "string" ? query.subscriptionStatus.trim().toLowerCase() : "";

  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    filter.$or = [
      { name: regex },
      { displayName: regex },
      { legalName: regex },
      { orgCode: regex },
      { businessEmail: regex },
      { industry: regex },
    ];
  }

  if (platformStatus) filter.platformStatus = platformStatus;
  if (plan) filter.plan = plan;
  if (subscriptionStatus) filter.subscriptionStatus = subscriptionStatus;

  return filter;
};

// ─────────────────────────────────────────
// GET /api/v1/organizations (and /api/organizations, /api/v1/org/all)
// List all registered organizations for website admin dashboard
// ─────────────────────────────────────────
export const getAllOrganizations = asyncHandler(async (req, res) => {
  const filter = buildOrganizationFilters(req.query);

  const organizations = await Organization.find(filter)
    .sort({ createdAt: -1 })
    .populate("ownerId", "name email")
    .populate("headOfficeLocationId", "name city")
    .lean();

  res.status(200).json({
    success: true,
    total: organizations.length,
    data: organizations,
  });
});
