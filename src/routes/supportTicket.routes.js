import express from "express";
import { body, param, query } from "express-validator";
import { authMiddleware } from "../middlewares/auth.middleware.js";
import {
  requireAnyPermission,
  requirePermission,
} from "../middlewares/rbac.middleware.js";
import { validateRequest } from "../middlewares/validateRequest.js";
import { supportUpload } from "../middlewares/supportUpload.middleware.js";
import { PERMISSIONS } from "../constants/permissions.js";
import {
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
} from "../models/supportTicket.model.js";
import * as controller from "../controllers/supportTicket.controller.js";

const router = express.Router();
router.use(authMiddleware);
const view = requirePermission(PERMISSIONS.SUPPORT_TICKETS_VIEW);
const id = param("id").isMongoId().withMessage("Invalid ticket ID.");
const paging = [
  query("page").optional().isInt({ min: 1 }),
  query("limit").optional().isInt({ min: 1, max: 100 }),
];
const upload = (req, res, next) =>
  supportUpload(req, res, (error) => (error ? next(error) : next()));
const validateBody = (allowed) =>
  body().custom((payload) => {
    const unknown = Object.keys(payload).filter((x) => !allowed.includes(x));
    if (unknown.length)
      throw new Error(`Unknown fields: ${unknown.join(", ")}`);
    return true;
  });
const optionFields = [
  "name",
  "description",
  "code",
  "departmentId",
  "defaultAssigneeId",
  "defaultPriority",
  "slaMinutes",
  "icon",
  "color",
  "isActive",
  "employeeVisible",
  "displayOrder",
];
const optionRules = (patch = false) => [
  validateBody(optionFields),
  body("name")
    [patch ? "optional" : "exists"]()
    .isString()
    .trim()
    .isLength({ min: 2, max: 100 }),
  body("description").optional().isString().trim().isLength({ max: 500 }),
  body("code")
    [patch ? "optional" : "exists"]()
    .matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  body("departmentId").optional({ nullable: true }).isMongoId(),
  body("defaultAssigneeId").optional({ nullable: true }).isMongoId(),
  body("defaultPriority").optional().isIn(SUPPORT_PRIORITIES),
  body("slaMinutes")
    [patch ? "optional" : "exists"]()
    .isInt({ min: 1, max: 525600 }),
  body("color")
    .optional()
    .matches(/^#[0-9A-Fa-f]{6}$/),
  body("isActive").optional().isBoolean(),
  body("employeeVisible").optional().isBoolean(),
  body("displayOrder").optional().isInt({ min: 0 }),
];

router.get(
  "/meta",
  requireAnyPermission(
    PERMISSIONS.SUPPORT_TICKETS_VIEW,
    PERMISSIONS.SUPPORT_TICKETS_CREATE,
  ),
  controller.meta,
);
router.get(
  "/incident-options/meta",
  requireAnyPermission(
    PERMISSIONS.SUPPORT_TICKETS_VIEW,
    PERMISSIONS.SUPPORT_TICKETS_CREATE,
  ),
  controller.incidentMeta,
);
router.patch(
  "/incident-options/reorder",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS),
  body("items").isArray({ min: 1, max: 100 }),
  body("items.*.id").isMongoId(),
  body("items.*.displayOrder").isInt({ min: 0 }),
  validateRequest,
  controller.reorderIncidentOptions,
);
router.get(
  "/incident-options",
  requireAnyPermission(
    PERMISSIONS.SUPPORT_TICKETS_VIEW,
    PERMISSIONS.SUPPORT_TICKETS_CREATE,
    PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS,
  ),
  ...paging,
  query("departmentId").optional().isMongoId(),
  query("priority").optional().isIn(SUPPORT_PRIORITIES),
  query("status").optional().isIn(["active", "inactive", "all"]),
  validateRequest,
  controller.listIncidentOptions,
);
router.post(
  "/incident-options",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS),
  ...optionRules(),
  validateRequest,
  controller.createIncidentOption,
);
router.get(
  "/incident-options/:id",
  requireAnyPermission(
    PERMISSIONS.SUPPORT_TICKETS_VIEW,
    PERMISSIONS.SUPPORT_TICKETS_CREATE,
    PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS,
  ),
  param("id").isMongoId(),
  validateRequest,
  controller.getIncidentOption,
);
router.patch(
  "/incident-options/:id/status",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS),
  param("id").isMongoId(),
  validateBody(["isActive"]),
  body("isActive").isBoolean(),
  validateRequest,
  controller.updateIncidentStatus,
);
router.patch(
  "/incident-options/:id",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS),
  param("id").isMongoId(),
  ...optionRules(true),
  validateRequest,
  controller.updateIncidentOption,
);
router.delete(
  "/incident-options/:id",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_MANAGE_INCIDENT_OPTIONS),
  param("id").isMongoId(),
  validateRequest,
  controller.deleteIncidentOption,
);

router.get("/tickets/summary", view, controller.summary);
router.get(
  "/tickets/export",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_EXPORT),
  controller.exportTickets,
);
router.get(
  "/tickets",
  view,
  ...paging,
  query("priority").optional().isIn(SUPPORT_PRIORITIES),
  query("scope").optional().isIn(["mine", "assigned", "all"]),
  validateRequest,
  controller.listTickets,
);
router.post(
  "/tickets",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_CREATE),
  upload,
  validateBody([
    "incidentOptionId",
    "subject",
    "description",
    "priority",
    "locationId",
    "device",
  ]),
  body("incidentOptionId").isMongoId(),
  body("subject").isString().trim().isLength({ min: 3, max: 150 }),
  body("description").isString().trim().isLength({ min: 5, max: 5000 }),
  body("priority").optional().isIn(SUPPORT_PRIORITIES),
  body("locationId")
    .optional({ values: "falsy" })
    .isMongoId()
    .withMessage("locationId must be a valid ID when provided."),
  body("device").optional().isString().trim().isLength({ max: 200 }),
  validateRequest,
  controller.createTicket,
);
router.get("/tickets/:id", view, id, validateRequest, controller.getTicket);
router.patch(
  "/tickets/:id",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_UPDATE),
  id,
  validateBody([
    "subject",
    "description",
    "priority",
    "locationId",
    "device",
    "watchers",
  ]),
  body("subject").optional().isString().trim().isLength({ min: 3, max: 150 }),
  body("description")
    .optional()
    .isString()
    .trim()
    .isLength({ min: 5, max: 5000 }),
  body("priority").optional().isIn(SUPPORT_PRIORITIES),
  body("locationId").optional().isMongoId(),
  body("watchers").optional().isArray({ max: 100 }),
  body("watchers.*").isMongoId(),
  validateRequest,
  controller.updateTicket,
);
router.patch(
  "/tickets/:id/assign",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_ASSIGN),
  id,
  validateBody(["assignedToId", "reason"]),
  body("assignedToId").optional({ nullable: true }).isMongoId(),
  body("reason").optional().isString().trim().isLength({ max: 500 }),
  validateRequest,
  controller.assignTicket,
);
router.patch(
  "/tickets/:id/status",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_CHANGE_STATUS),
  id,
  validateBody(["status", "reason", "resolutionSummary"]),
  body("status").isIn(SUPPORT_STATUSES),
  body("reason").optional().isString().trim().isLength({ max: 500 }),
  body("resolutionSummary")
    .optional({ nullable: true })
    .isString()
    .trim()
    .isLength({ max: 2000 }),
  validateRequest,
  controller.changeStatus,
);
router.post(
  "/tickets/:id/reopen",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_CHANGE_STATUS),
  id,
  validateBody(["reason"]),
  body("reason").isString().trim().isLength({ min: 1, max: 500 }),
  validateRequest,
  controller.reopen,
);
router.patch(
  "/tickets/:id/sla",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_EDIT_SLA),
  id,
  validateBody(["dueAt", "slaMinutes", "reason"]),
  body().custom((x) => {
    if (Boolean(x.dueAt) === Boolean(x.slaMinutes))
      throw new Error("Provide exactly one of dueAt or slaMinutes.");
    return true;
  }),
  body("dueAt").optional().isISO8601(),
  body("slaMinutes").optional().isInt({ min: 1, max: 525600 }),
  body("reason").isString().trim().isLength({ min: 1, max: 500 }),
  validateRequest,
  controller.overrideSla,
);
router.get(
  "/tickets/:id/comments",
  view,
  id,
  ...paging,
  query("type").optional().isIn(["all", "public_comment", "internal_note"]),
  validateRequest,
  controller.listComments,
);
router.post(
  "/tickets/:id/comments",
  requireAnyPermission(
    PERMISSIONS.SUPPORT_TICKETS_COMMENT,
    PERMISSIONS.SUPPORT_TICKETS_INTERNAL_NOTE,
  ),
  upload,
  id,
  body("type").optional().isIn(["public_comment", "internal_note"]),
  body("body").isString().trim().isLength({ min: 1, max: 5000 }),
  validateRequest,
  controller.addComment,
);
router.patch(
  "/tickets/:id/comments/:commentId",
  requireAnyPermission(
    PERMISSIONS.SUPPORT_TICKETS_COMMENT,
    PERMISSIONS.SUPPORT_TICKETS_INTERNAL_NOTE,
  ),
  id,
  param("commentId").isMongoId(),
  validateBody(["body"]),
  body("body").isString().trim().isLength({ min: 1, max: 5000 }),
  validateRequest,
  controller.editComment,
);
router.delete(
  "/tickets/:id/comments/:commentId",
  requireAnyPermission(
    PERMISSIONS.SUPPORT_TICKETS_COMMENT,
    PERMISSIONS.SUPPORT_TICKETS_INTERNAL_NOTE,
  ),
  id,
  param("commentId").isMongoId(),
  validateRequest,
  controller.deleteComment,
);
router.get(
  "/tickets/:id/activity",
  view,
  id,
  ...paging,
  query("visibility").optional().isIn(["all", "public", "internal"]),
  validateRequest,
  controller.listActivity,
);
router.post(
  "/tickets/:id/attachments",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_UPDATE),
  upload,
  id,
  validateRequest,
  controller.addAttachments,
);
router.delete(
  "/tickets/:id/attachments/:attachmentId",
  view,
  id,
  param("attachmentId").isMongoId(),
  validateRequest,
  controller.deleteAttachment,
);
router.get(
  "/tickets/:id/attachments/:attachmentId/download",
  view,
  id,
  param("attachmentId").isMongoId(),
  validateRequest,
  controller.downloadAttachment,
);
router.delete(
  "/tickets/:id",
  requirePermission(PERMISSIONS.SUPPORT_TICKETS_DELETE),
  id,
  validateRequest,
  controller.deleteTicket,
);
export default router;
