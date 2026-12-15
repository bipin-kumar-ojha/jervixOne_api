import mongoose from 'mongoose';
import { Role } from '../models/role.model.js';
import { PERMISSIONS } from '../constants/permissions.js';
import dotenv from 'dotenv';

dotenv.config();

await mongoose.connect(process.env.MONGODB_URI);

const roles = [
  {
    name: 'Super Admin',
    description: 'Full access',
    isSystem: true,
    permissions: []
  },
  {
    name: 'Admin',
    description: 'Manage users and roles',
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.USERS_VIEW,
      PERMISSIONS.USERS_CREATE,
      PERMISSIONS.USERS_UPDATE,
      PERMISSIONS.ROLES_VIEW,
      PERMISSIONS.ROLES_CREATE,
      PERMISSIONS.ROLES_UPDATE,
      PERMISSIONS.SETTINGS_VIEW,
      PERMISSIONS.EMPLOYEE_CREATE,
      PERMISSIONS.EMPLOYEE_VIEW,
      PERMISSIONS.EMPLOYEE_UPDATE,
      PERMISSIONS.EMPLOYEE_DELETE,
      PERMISSIONS.EMPLOYEE_STATUS_UPDATE,
      PERMISSIONS.EMPLOYEE_VIEW_SENSITIVE,
      PERMISSIONS.DEPARTMENTS_VIEW,
      PERMISSIONS.TEAMS_VIEW,
      PERMISSIONS.DESIGNATION_VIEW,
      PERMISSIONS.PROJECTS_VIEW,
      PERMISSIONS.TASK_MANAGEMENT_VIEW,
      PERMISSIONS.TASK_ASSIGNMENTS_VIEW,
      PERMISSIONS.AUDIT_VIEW,
      PERMISSIONS.ACTIVITY_LOGS_VIEW
      ,PERMISSIONS.HOLIDAYS_VIEW
      ,PERMISSIONS.HOLIDAYS_CREATE
      ,PERMISSIONS.HOLIDAYS_UPDATE
      ,PERMISSIONS.HOLIDAYS_DELETE
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('supportTickets.'))
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('companyProfile.') || permission.startsWith('locations.'))
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('attendance.'))
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('leave.'))
    ]
  },
  {
    name: 'Viewer',
    description: 'Read-only access',
    permissions: [
      PERMISSIONS.DASHBOARD_VIEW,
      PERMISSIONS.USERS_VIEW,
      PERMISSIONS.ROLES_VIEW,
      PERMISSIONS.EMPLOYEE_VIEW,
      PERMISSIONS.DEPARTMENTS_VIEW,
      PERMISSIONS.TEAMS_VIEW,
      PERMISSIONS.DESIGNATION_VIEW,
      PERMISSIONS.PROJECTS_VIEW,
      PERMISSIONS.TASK_MANAGEMENT_VIEW,
      PERMISSIONS.TASK_ASSIGNMENTS_VIEW
      ,PERMISSIONS.HOLIDAYS_VIEW
    ]
  }
  ,
  {
    name: 'Employee',
    description: 'Employee access',
    permissions: [PERMISSIONS.HOLIDAYS_VIEW, PERMISSIONS.SUPPORT_TICKETS_VIEW, PERMISSIONS.SUPPORT_TICKETS_CREATE, PERMISSIONS.SUPPORT_TICKETS_COMMENT, PERMISSIONS.COMPANY_PROFILE_VIEW, PERMISSIONS.LOCATIONS_VIEW, PERMISSIONS.ATTENDANCE_VIEW_OWN, PERMISSIONS.ATTENDANCE_CHECKIN, PERMISSIONS.ATTENDANCE_CHECKOUT, PERMISSIONS.ATTENDANCE_BREAK, PERMISSIONS.ATTENDANCE_REQUEST_CORRECTION, PERMISSIONS.ATTENDANCE_SETTINGS_VIEW, PERMISSIONS.LEAVE_VIEW_OWN, PERMISSIONS.LEAVE_APPLY, PERMISSIONS.LEAVE_WITHDRAW]
  },
  {
    name: 'Support Agent',
    description: 'Support ticket agent access',
    permissions: [
      PERMISSIONS.SUPPORT_TICKETS_VIEW,
      PERMISSIONS.SUPPORT_TICKETS_VIEW_ALL,
      PERMISSIONS.SUPPORT_TICKETS_UPDATE,
      PERMISSIONS.SUPPORT_TICKETS_ASSIGN,
      PERMISSIONS.SUPPORT_TICKETS_CHANGE_STATUS,
      PERMISSIONS.SUPPORT_TICKETS_COMMENT,
      PERMISSIONS.SUPPORT_TICKETS_INTERNAL_NOTE
    ]
  },
  {
    name: 'HR',
    description: 'Human resources administration',
    permissions: [
      PERMISSIONS.EMPLOYEE_CREATE,
      PERMISSIONS.EMPLOYEE_VIEW,
      PERMISSIONS.EMPLOYEE_UPDATE,
      PERMISSIONS.EMPLOYEE_DELETE,
      PERMISSIONS.EMPLOYEE_STATUS_UPDATE,
      PERMISSIONS.EMPLOYEE_VIEW_SENSITIVE,
      PERMISSIONS.HOLIDAYS_VIEW,
      PERMISSIONS.HOLIDAYS_CREATE,
      PERMISSIONS.HOLIDAYS_UPDATE,
      PERMISSIONS.HOLIDAYS_DELETE
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('supportTickets.'))
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('companyProfile.') || permission.startsWith('locations.'))
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('attendance.'))
      ,...Object.values(PERMISSIONS).filter((permission) => permission.startsWith('leave.'))
    ]
  }
];

for (const role of roles) {
  const result = await Role.updateOne(
    { name: role.name, organizationId: null },
    { $setOnInsert: { name: role.name, description: role.description, isSystem: role.isSystem || false }, $addToSet: { permissions: { $each: role.permissions } } },
    { upsert: true },
  );
  console.log(`${result.upsertedCount ? "Role created" : "Role updated"}: ${role.name}`);
}

process.exit();
