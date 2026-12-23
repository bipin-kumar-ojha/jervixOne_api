
import express from 'express';
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import roleRoutes from './routes/role.routes.js';
import permissionRoutes from './routes/permission.routes.js';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { errorMiddleware } from './middlewares/error.middleware.js';
import { globalRateLimiter } from './middlewares/globalRateLimit.middleware.js';
import { requestIdMiddleware } from './middlewares/requestId.middleware.js';
import orgRoutes from "./routes/org.routes.js";
import employeeRoutes from "./routes/employee.routes.js";
import designationRoutes from "./routes/designation.routes.js";
import departmentRoutes from "./routes/department.routes.js";
import teamRoutes from "./routes/team.routes.js";
import projectRoutes from "./routes/project.routes.js";
import projectAssignmentRoutes from "./routes/projectAssignment.routes.js";
import taskRoutes from "./routes/task.routes.js";
import websiteLeadRoutes, { productLeadRouter } from "./routes/websiteLead.routes.js";
import demoRequestRoutes from "./routes/demoRequest.routes.js";
import partnerRoutes from "./routes/partner.routes.js";
import campaignRoutes from "./routes/campaign.routes.js";
import analyticsRoutes from "./routes/analytics.routes.js";
import attendanceRoutes from "./routes/attendance.routes.js";
import holidayRoutes from "./routes/holiday.routes.js";
import supportTicketRoutes from "./routes/supportTicket.routes.js";
import leaveRoutes from "./routes/leave.routes.js";
import salaryComponentRoutes from "./routes/salaryComponent.routes.js";
import salaryTemplateRoutes from "./routes/salaryTemplate.routes.js";
import internalOrganizationRoutes from "./routes/internal/organization.routes.js";
import internalAuthRoutes from "./routes/internal/auth.routes.js";
import internalModuleRoutes from "./routes/internal/module.routes.js";
import internalModuleCategoryRoutes from "./routes/internal/moduleCategory.routes.js";
import internalPlanModuleRoutes from "./routes/internal/planModule.routes.js";
import paymentRoutes from "./routes/payment.routes.js";

import moduleRoutes from "./routes/module.routes.js";
import subscriptionRoutes from "./routes/subscription.routes.js";
import internalPlanRoutes from "./routes/internal/subscriptionPlan.routes.js";
import internalSubscriptionRoutes from "./routes/internal/subscription.routes.js";
import internalPromoRoutes from "./routes/internal/promoCode.routes.js";
import internalDashboardRoutes from "./routes/internal/dashboard.routes.js";
import internalAuditRoutes from "./routes/internal/audit.routes.js";
import { authMiddleware, requireWebsiteAdmin } from "./middlewares/auth.middleware.js";
import { getAllOrganizations } from "./controllers/org.controller.js";
import { requireOrganizationModule } from "./middlewares/moduleAccess.middleware.js";
import { balanceRouter as leaveBalanceRoutes, policyRouter as leavePolicyRoutes, reportRouter as leaveReportRoutes, settingsRouter as leaveSettingsRoutes, setupRouter as leaveSetupRoutes, typeRouter as leaveTypeRoutes } from "./routes/leaveAdmin.routes.js";

const app = express();
app.disable('x-powered-by');
app.set("trust proxy", true);
app.use(
  helmet({
    contentSecurityPolicy: false, // usually handled by frontend
    crossOriginEmbedderPolicy: false
  })
);
app.use((req, res, next) => {
  res.setHeader("X-Powered-By", "Jervix");
  next();
});



const allowedOrigins = [
  'http://localhost:4200',        // Angular local
  'http://localhost:3500',        // Angular local
  'http://localhost:5173',        // React Vite local
  'http://localhost:4173',        // Vite preview local
  'http://localhost:3000',        // React local
  'https://jervix.com',           // Website
  'https://www.jervix.com',    // Website with www
  'https://one.jervix.com'        // Jervix One App
];

app.use(
  cors({
    origin: function (origin, callback) {
      // allow requests with no origin (Postman, server-to-server)
      if (!origin) return callback(null, true);

      if (allowedOrigins.includes(origin)) {
        callback(null, true);
      } else {
        callback(new Error('Not allowed by CORS'));
      }
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    credentials: true
  })
);
app.use(compression());
app.get('/', (req, res) => {
  res.send('🚀 Jervix One API is running');
});
app.get("/health", (req, res) => {
  res.status(200).json({
    brand: "Jervix",
    service: "Jervix Auth API",
    status: "OK",
    uptime: process.uptime(),
    timestamp: new Date()
  });
});
app.use(globalRateLimiter);


app.use(requestIdMiddleware);
const defaultJsonParser = express.json({ limit: "10kb" });
const campaignJsonParser = express.json({ limit: "2mb" });
app.use((req, res, next) => {
  if (req.path.startsWith("/api/v1/campaigns") || req.path.startsWith("/api/campaigns")) {
    return campaignJsonParser(req, res, next);
  }
  return defaultJsonParser(req, res, next);
});



app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/modules", moduleRoutes);
app.use("/api/modules", moduleRoutes);
app.use("/api/organization/modules", moduleRoutes);
app.use('/api/v1/users', authMiddleware, requireOrganizationModule("users_roles"), userRoutes);
app.use('/api/v1/roles', authMiddleware, requireOrganizationModule("users_roles"), roleRoutes);
app.use('/api/v1/permissions', authMiddleware, requireOrganizationModule("users_roles"), permissionRoutes);
app.use("/api/v1/org", orgRoutes);
const adminOrganizationsAccess = [authMiddleware, requireWebsiteAdmin, getAllOrganizations];
app.get("/api/v1/organizations", ...adminOrganizationsAccess);
app.get("/api/organizations", ...adminOrganizationsAccess);
app.use("/api/v1/internal/auth", internalAuthRoutes);
app.use("/api/v1/internal/modules", internalModuleRoutes);
app.use("/api/internal/modules", internalModuleRoutes);
app.use("/api/v1/internal/module-categories", internalModuleCategoryRoutes);
app.use("/api/internal/module-categories", internalModuleCategoryRoutes);
app.use("/api/v1/internal/organizations", internalOrganizationRoutes);

app.use("/api/internal/organizations", internalOrganizationRoutes);
app.use("/api/v1/internal/plans", internalPlanModuleRoutes);
app.use("/api/internal/plans", internalPlanModuleRoutes);
app.use("/api/v1/internal/subscription-plans", internalPlanModuleRoutes);
app.use("/api/internal/subscription-plans", internalPlanModuleRoutes);
app.use("/api/v1/internal/subscription-plans", internalPlanRoutes);
app.use("/api/internal/subscription-plans", internalPlanRoutes);
app.use("/api/v1/internal/subscriptions", internalSubscriptionRoutes);
app.use("/api/v1/internal/promo-codes", internalPromoRoutes);
app.use("/api/v1/internal/dashboard", internalDashboardRoutes);
app.use("/api/v1/internal/audit-logs", internalAuditRoutes);
app.use("/api/v1/subscription", subscriptionRoutes);
const tenantModule = (key) => [authMiddleware, requireOrganizationModule(key)];
app.use("/api/v1/employees", ...tenantModule("employees"), employeeRoutes);
app.use("/api/v1/designations", ...tenantModule("organization_structure"), designationRoutes);
app.use("/api/v1/departments", ...tenantModule("organization_structure"), departmentRoutes);
app.use("/api/v1/teams", ...tenantModule("organization_structure"), teamRoutes);
app.use("/api/v1/projects", ...tenantModule("projects"), projectRoutes);
app.use("/api/v1/project-assignments", ...tenantModule("projects"), projectAssignmentRoutes);
app.use("/api/v1/tasks", ...tenantModule("projects"), taskRoutes);
app.use("/api/v1/attendance", ...tenantModule("attendance"), attendanceRoutes);
app.use("/api/v1/holidays", ...tenantModule("holidays"), holidayRoutes);
app.use("/api/v1/support", ...tenantModule("support"), supportTicketRoutes);
app.use("/api/v1/leaves", ...tenantModule("leave"), leaveRoutes);
app.use("/api/payroll/salary-components", ...tenantModule("payroll"), salaryComponentRoutes);
app.use("/api/payroll/salary-templates", ...tenantModule("payroll"), salaryTemplateRoutes);
app.use("/api/v1/leave-management", ...tenantModule("leave"), leaveSetupRoutes);
app.use("/api/v1/leave-types", ...tenantModule("leave"), leaveTypeRoutes);
app.use("/api/v1/leave-policies", ...tenantModule("leave"), leavePolicyRoutes);
app.use("/api/v1/leave-balances", ...tenantModule("leave"), leaveBalanceRoutes);
app.use("/api/v1/leave-settings", ...tenantModule("leave"), leaveSettingsRoutes);
app.use("/api/v1/leave-reports", ...tenantModule("leave"), leaveReportRoutes);
app.use("/api/holidays", ...tenantModule("holidays"), holidayRoutes);
app.use("/api/v1/website-leads", websiteLeadRoutes);
app.use("/api/website-leads", websiteLeadRoutes);
app.use("/api/v1/product-leads", productLeadRouter);
app.use("/api/product-leads", productLeadRouter);
app.use("/api/v1/demo-requests", demoRequestRoutes);
app.use("/api/demo-requests", demoRequestRoutes);
app.use("/api/v1/partners", partnerRoutes);
app.use("/api/partners", partnerRoutes);
app.use("/api/v1/campaigns", campaignRoutes);
app.use("/api/campaigns", campaignRoutes);
app.use("/api/v1/analytics", analyticsRoutes);
app.use("/api/analytics", analyticsRoutes);
app.use("/api/v1/payments", paymentRoutes);
app.use("/api/v1", (req, res) => res.status(404).json({ success: false, message: "API route not found." }));
app.use(errorMiddleware);

export default app;
