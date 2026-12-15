import mongoose from "mongoose";
import { connectDatabase } from "../config/database.js";
import { Module } from "../models/module.model.js";
import { PlanModule } from "../models/planModule.model.js";
import { SubscriptionPlan } from "../models/internal/subscriptionPlan.model.js";

const DEFAULT_SEEDS = [
  // Primary Sidebar Modules
  { name: "Dashboard", moduleCode: "DASHBOARD", route: "/dashboard", description: "Organization dashboard and summaries", icon: "layout-dashboard", category: "Core", placement: "sidebar", displayOrder: 0, isCore: true, isPremium: false, status: "active" },
  { name: "Employees", moduleCode: "EMPLOYEES", route: "/employees", description: "Employee records and lifecycle", icon: "users", category: "People", placement: "sidebar", displayOrder: 1, isCore: true, isPremium: false, status: "active" },
  { name: "Departments", moduleCode: "DEPARTMENTS", route: "/departments", description: "Organization departments", icon: "building-2", category: "People", placement: "sidebar", displayOrder: 2, isCore: false, isPremium: false, status: "active" },
  { name: "Designations", moduleCode: "DESIGNATIONS", route: "/designations", description: "Job titles and designations", icon: "briefcase", category: "People", placement: "sidebar", displayOrder: 3, isCore: false, isPremium: false, status: "active" },
  { name: "Teams", moduleCode: "TEAMS", route: "/teams", description: "Cross-functional teams", icon: "user-plus", category: "People", placement: "sidebar", displayOrder: 4, isCore: false, isPremium: false, status: "active" },
  { name: "Attendance", moduleCode: "ATTENDANCE", route: "/attendance", description: "Employee attendance and check-in management", icon: "calendar-check", category: "Operations", placement: "sidebar", displayOrder: 5, isCore: true, isPremium: false, status: "active" },
  { name: "Leave Management", moduleCode: "LEAVE_MANAGEMENT", route: "/leaves", description: "Leave requests, policies and balances", icon: "calendar-days", category: "Operations", placement: "sidebar", displayOrder: 6, isCore: true, isPremium: false, status: "active" },
  { name: "Projects", moduleCode: "PROJECTS", route: "/projects", description: "Project management and tracking", icon: "folder-kanban", category: "Work", placement: "sidebar", displayOrder: 7, isCore: true, isPremium: false, status: "active" },
  { name: "Tasks", moduleCode: "TASKS", route: "/tasks", description: "Task assignments and tracking", icon: "check-square", category: "Work", placement: "sidebar", displayOrder: 8, isCore: true, isPremium: false, status: "active" },
  { name: "Timesheets", moduleCode: "TIMESHEETS", route: "/timesheets", description: "Employee work hours tracking", icon: "clock", category: "Work", placement: "sidebar", displayOrder: 9, isCore: false, isPremium: false, status: "active" },
  { name: "Payroll", moduleCode: "PAYROLL", route: "/payroll", description: "Salary components, templates and payroll", icon: "wallet", category: "Finance", placement: "sidebar", displayOrder: 10, isCore: false, isPremium: true, status: "inactive" },
  { name: "Payslips", moduleCode: "PAYSLIPS", route: "/payslips", description: "Employee salary slips", icon: "file-text", category: "Finance", placement: "sidebar", displayOrder: 11, isCore: false, isPremium: false, status: "inactive" },
  { name: "Invoices", moduleCode: "INVOICE", route: "/invoice", description: "Client invoices and billing management", icon: "receipt", category: "Finance", placement: "sidebar", displayOrder: 12, isCore: false, isPremium: true, status: "active" },
  { name: "Users", moduleCode: "USERS", route: "/users", description: "System user access management", icon: "user-cog", category: "Management", placement: "sidebar", displayOrder: 13, isCore: true, isPremium: false, status: "active" },
  { name: "Roles & Permissions", moduleCode: "ROLES", route: "/roles", description: "Role-based access control", icon: "shield", category: "Management", placement: "sidebar", displayOrder: 14, isCore: true, isPremium: false, status: "active" },

  // Workspace Menu Modules
  { name: "Holidays", moduleCode: "HOLIDAYS", route: "/holidays", description: "Holiday calendars and schedules", icon: "calendar", category: "Operations", placement: "workspace", displayOrder: 20, isCore: false, isPremium: false, status: "active" },
  { name: "HR Handbook", moduleCode: "HR_HANDBOOK", route: "/hr-handbook", description: "Company policies and documents", icon: "book-open", category: "Engagement", placement: "workspace", displayOrder: 21, isCore: false, isPremium: false, status: "active" },
  { name: "Knowledge Base", moduleCode: "KNOWLEDGE_BASE", route: "/knowledge-base", description: "Guides and documentation", icon: "help-circle", category: "Engagement", placement: "workspace", displayOrder: 22, isCore: false, isPremium: false, status: "active" },
  { name: "Announcements", moduleCode: "ANNOUNCEMENTS", route: "/announcements", description: "Company-wide announcements", icon: "megaphone", category: "Engagement", placement: "workspace", displayOrder: 23, isCore: false, isPremium: false, status: "active" },
  { name: "Reports", moduleCode: "REPORTS", route: "/reports", description: "Reports and analytics", icon: "bar-chart", category: "Analytics", placement: "workspace", displayOrder: 24, isCore: false, isPremium: false, status: "active" },
  { name: "Support Tickets", moduleCode: "SUPPORT", route: "/support", description: "Support tickets and incident management", icon: "life-buoy", category: "Support", placement: "workspace", displayOrder: 25, isCore: false, isPremium: false, status: "active" },
  { name: "Social Hub", moduleCode: "SOCIAL_HUB", route: "/social-hub", description: "Social media management and publishing", icon: "share-2", category: "Engagement", placement: "workspace", displayOrder: 26, isCore: false, isPremium: true, status: "coming_soon" },
  { name: "Company Profile", moduleCode: "COMPANY_PROFILE", route: "/company-profile", description: "Company profile and branding", icon: "building", category: "Platform", placement: "workspace", displayOrder: 27, isCore: false, isPremium: false, status: "active" },

  // Settings Modules
  { name: "System Settings", moduleCode: "SYSTEM_SETTINGS", route: "/settings", description: "General system configuration", icon: "settings", category: "Platform", placement: "settings", displayOrder: 30, isCore: true, isPremium: false, status: "active" },
  { name: "Audit Logs", moduleCode: "AUDIT_LOGS", route: "/audit-logs", description: "Security and activity audit trails", icon: "activity", category: "Governance", placement: "settings", displayOrder: 31, isCore: false, isPremium: false, status: "active" },
];

/**
 * Optional seed helper (if run directly via npm run db:seed-modules)
 */
export const seedModulesAndPlans = async () => {
  console.log("🌱 Seeding modules with placements...");

  const seededModules = [];

  for (const moduleDef of DEFAULT_SEEDS) {
    const doc = await Module.findOneAndUpdate(
      { moduleCode: moduleDef.moduleCode },
      {
        $set: {
          name: moduleDef.name,
          route: moduleDef.route,
          description: moduleDef.description,
          icon: moduleDef.icon,
          category: moduleDef.category,
          placement: moduleDef.placement || "sidebar",
          displayOrder: moduleDef.displayOrder,
          isCore: moduleDef.isCore,
          isPremium: moduleDef.isPremium,
          status: moduleDef.status,
        },
      },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    seededModules.push(doc);
    console.log(`  ✓ Module [${doc.moduleCode}] (${doc.placement} / ${doc.status}) - ${doc.name}`);
  }

  const moduleMap = new Map(seededModules.map((m) => [m.moduleCode, m._id]));

  const launchPlan = await SubscriptionPlan.findOne({ code: "JERVIXONE_LAUNCH" });
  if (launchPlan) {
    console.log(`\n📦 Assigning modules to Launch Plan (${launchPlan.name})...`);
    const launchPlanModuleConfig = [
      { code: "DASHBOARD", enabled: true },
      { code: "EMPLOYEES", enabled: true },
      { code: "DEPARTMENTS", enabled: true },
      { code: "DESIGNATIONS", enabled: true },
      { code: "TEAMS", enabled: true },
      { code: "ATTENDANCE", enabled: true },
      { code: "LEAVE_MANAGEMENT", enabled: true },
      { code: "PROJECTS", enabled: true },
      { code: "TASKS", enabled: true },
      { code: "HOLIDAYS", enabled: true },
      { code: "HR_HANDBOOK", enabled: true },
      { code: "REPORTS", enabled: true },
      { code: "SUPPORT", enabled: true },
      { code: "SOCIAL_HUB", enabled: false },
      { code: "PAYROLL", enabled: false },
    ];

    for (const item of launchPlanModuleConfig) {
      const moduleId = moduleMap.get(item.code);
      if (moduleId) {
        await PlanModule.findOneAndUpdate(
          { planId: launchPlan._id, moduleId },
          { $set: { enabled: item.enabled } },
          { upsert: true, new: true, setDefaultsOnInsert: true }
        );
      }
    }
  }

  console.log("\n✅ Module seeding completed successfully.");
};

if (process.argv[1]?.endsWith("seedModules.js")) {
  try {
    await connectDatabase();
    await seedModulesAndPlans();
  } catch (error) {
    console.error("❌ Seeding failed:", error);
    process.exit(1);
  } finally {
    await mongoose.disconnect();
  }
}
