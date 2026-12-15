import { PERMISSIONS } from '../constants/permissions.js';

export const getAllPermissions = async (req, res) => {
  const holidays = [
    { key: PERMISSIONS.HOLIDAYS_VIEW, action: 'view', description: 'View organization holidays' },
    { key: PERMISSIONS.HOLIDAYS_CREATE, action: 'create', description: 'Create organization holidays' },
    { key: PERMISSIONS.HOLIDAYS_UPDATE, action: 'update', description: 'Update organization holidays' },
    { key: PERMISSIONS.HOLIDAYS_DELETE, action: 'delete', description: 'Delete organization holidays' },
  ];
  const support = [
    [PERMISSIONS.SUPPORT_TICKETS_VIEW, 'view', 'View support tickets allowed by access scope'],
    [PERMISSIONS.SUPPORT_TICKETS_VIEW_ALL, 'view_all', 'View all support tickets in the organization'],
    [PERMISSIONS.SUPPORT_TICKETS_CREATE, 'create', 'Raise support tickets'],
    [PERMISSIONS.SUPPORT_TICKETS_UPDATE, 'update', 'Update permitted support ticket fields'],
    [PERMISSIONS.SUPPORT_TICKETS_ASSIGN, 'assign', 'Assign or reassign support tickets'],
    [PERMISSIONS.SUPPORT_TICKETS_CHANGE_STATUS, 'change_status', 'Change support ticket status'],
    [PERMISSIONS.SUPPORT_TICKETS_COMMENT, 'comment', 'Comment on support tickets'],
    [PERMISSIONS.SUPPORT_TICKETS_INTERNAL_NOTE, 'internal_note', 'Add internal support notes'],
    [PERMISSIONS.SUPPORT_TICKETS_EDIT_SLA, 'edit_sla', 'Edit support ticket SLA'],
    [PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS, 'manage_incident_options', 'Manage incident options'],
    [PERMISSIONS.SUPPORT_TICKETS_DELETE, 'delete', 'Soft-delete support tickets'],
    [PERMISSIONS.SUPPORT_TICKETS_EXPORT, 'export', 'Export support tickets'],
  ].map(([key, action, description]) => ({ key, action, description }));
  const companyProfile = [
    [PERMISSIONS.COMPANY_PROFILE_VIEW, 'view', 'View Company Profile'],
    [PERMISSIONS.COMPANY_PROFILE_UPDATE, 'update', 'Update Company Profile'],
    [PERMISSIONS.COMPANY_PROFILE_VIEW_LEGAL, 'view_legal', 'View Company Legal Information'],
    [PERMISSIONS.COMPANY_PROFILE_UPDATE_LEGAL, 'update_legal', 'Update Company Legal Information'],
    [PERMISSIONS.COMPANY_PROFILE_MANAGE_BRANDING, 'manage_branding', 'Manage Company Branding'],
  ].map(([key, action, description]) => ({ key, action, description }));
  const locations = [
    [PERMISSIONS.LOCATIONS_VIEW, 'view', 'View Office Locations'],
    [PERMISSIONS.LOCATIONS_CREATE, 'create', 'Create Office Locations'],
    [PERMISSIONS.LOCATIONS_UPDATE, 'update', 'Update Office Locations'],
    [PERMISSIONS.LOCATIONS_DELETE, 'delete', 'Delete Office Locations'],
  ].map(([key, action, description]) => ({ key, action, description }));
  const attendance = [
    [PERMISSIONS.ATTENDANCE_VIEW, 'view', 'View organization attendance'],
    [PERMISSIONS.ATTENDANCE_VIEW_OWN, 'view_own', 'View own attendance'],
    [PERMISSIONS.ATTENDANCE_CHECKIN, 'checkin', 'Check in through the employee portal'],
    [PERMISSIONS.ATTENDANCE_CHECKOUT, 'checkout', 'Check out through the employee portal'],
    [PERMISSIONS.ATTENDANCE_BREAK, 'break', 'Track attendance breaks'],
    [PERMISSIONS.ATTENDANCE_EDIT, 'edit', 'Edit attendance through the legacy flow'],
    [PERMISSIONS.ATTENDANCE_EXPORT, 'export', 'Export attendance'],
    [PERMISSIONS.ATTENDANCE_REQUEST_CORRECTION, 'request_correction', 'Request attendance corrections'],
    [PERMISSIONS.ATTENDANCE_APPROVE_CORRECTION, 'approve_correction', 'Review attendance corrections'],
    [PERMISSIONS.ATTENDANCE_MANUAL_CREATE, 'manual_create', 'Create manual attendance'],
    [PERMISSIONS.ATTENDANCE_MANUAL_UPDATE, 'manual_update', 'Update manual attendance'],
    [PERMISSIONS.ATTENDANCE_APPROVE, 'approve', 'Approve attendance'],
    [PERMISSIONS.ATTENDANCE_REJECT, 'reject', 'Reject attendance'],
    [PERMISSIONS.ATTENDANCE_BIOMETRIC_IMPORT, 'biometric_import', 'Import biometric attendance CSV'],
    [PERMISSIONS.ATTENDANCE_BIOMETRIC_REPLACE, 'biometric_replace', 'Replace biometric import conflicts'],
    [PERMISSIONS.ATTENDANCE_SETTINGS_VIEW, 'settings_view', 'View attendance settings'],
    [PERMISSIONS.ATTENDANCE_SETTINGS_UPDATE, 'settings_update', 'Update attendance settings'],
  ].map(([key, action, description]) => ({ key, action, description }));
  const leave = Object.entries(PERMISSIONS).filter(([name]) => name.startsWith('LEAVE_')).map(([, key]) => ({ key, action: key.slice('leave.'.length).replaceAll('.', '_'), description: key.split('.').map((part) => part.replaceAll('_', ' ')).join(' ') }));
  const employee = Object.entries(PERMISSIONS).filter(([name]) => name.startsWith('EMPLOYEE_')).map(([, key]) => ({ key, action: key.slice('employee.'.length).replaceAll('.', '_'), description: key.split('.').map((part) => part.replaceAll('_', ' ')).join(' ') }));
  const payroll = Object.entries(PERMISSIONS).filter(([name]) => name.startsWith('PAYROLL_')).map(([, key]) => ({ key, action: key.slice('payroll.'.length).replaceAll('.', '_'), description: key.split('.').map((part) => part.replaceAll('_', ' ')).join(' ') }));
  return res.json({
    success: true,
    data: PERMISSIONS,
    modules: [
      {
        key: 'holidays',
        name: 'Holiday Calendar',
        permissions: holidays,
      },
      { key: 'supportTickets', name: 'Support Tickets', permissions: support },
      { key: 'companyProfile', name: 'Company Profile', permissions: companyProfile },
      { key: 'locations', name: 'Office Locations', permissions: locations },
      { key: 'attendance', name: 'Attendance', permissions: attendance },
      { key: 'leave', name: 'Leave Management', permissions: leave },
      { key: 'employee', name: 'Employees', permissions: employee },
      { key: 'payroll', name: 'Payroll', permissions: payroll },
    ],
  });
};
