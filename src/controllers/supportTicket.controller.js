import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { logAudit } from "../services/audit.service.js";
import { Department } from "../models/department.model.js";
import { Location } from "../models/location.model.js";
import { User } from "../models/user.model.js";
import { SUPPORT_PRIORITIES, SUPPORT_STATUSES } from "../models/supportTicket.model.js";
import { SUPPORT_ALLOWED_MIME_TYPES, SUPPORT_MAX_FILES, SUPPORT_MAX_FILE_SIZE } from "../middlewares/supportUpload.middleware.js";
import * as service from "../services/supportTicket.service.js";

const org = (req) => {
  if (!req.user?.organizationId) throw new ApiError(400, "No organization linked to your account.");
  return req.user.organizationId;
};
const send = (res, data, message, status = 200, extra = {}) => res.status(status).json({ success: true, ...(message && { message }), data, ...extra });
const has = (req, key) => Boolean(req.user.role?.isSystem || String(req.user.role?.name).toLowerCase() === "super admin" || req.user.role?.permissions?.includes(key));
const audit = (req, action, resourceId, metadata = {}) => logAudit({ userId: req.user._id, organizationId: org(req), action, resource: "supportTicket", resourceId, metadata, req });

export const meta = asyncHandler(async (req, res) => {
  const organizationId = org(req);
  const [incidentOptions, locations, departments, supportAgents] = await Promise.all([
    service.listIncidentOptions(organizationId, { limit: 100 }, false),
    Location.find({ organizationId, status: "active" }).select("name city").lean(),
    Department.find({ organizationId, isActive: true }).select("name").lean(),
    has(req, "supportTickets.view_all") ? User.find({ organizationId, isActive: true, isDeleted: false }).select("name email").lean() : [],
  ]);
  const permissions = req.user.role?.permissions || [];
  send(res, { statuses: SUPPORT_STATUSES.map((value) => ({ value, label: value.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase()) })), priorities: SUPPORT_PRIORITIES.map((value) => ({ value, label: value[0].toUpperCase() + value.slice(1) })), incidentOptions: incidentOptions.data, locations, departments, supportAgents, defaults: { priority: "medium", status: "open" }, attachment: { maximumFileSize: SUPPORT_MAX_FILE_SIZE, maximumFiles: SUPPORT_MAX_FILES, allowedTypes: SUPPORT_ALLOWED_MIME_TYPES }, permissions: Object.fromEntries(["view_all","create","update","assign","change_status","internal_note","edit_sla","manage_incident_options","delete","export"].map((x) => [`can${x.split("_").map((p) => p[0].toUpperCase() + p.slice(1)).join("")}`, permissions.includes(`supportTickets.${x}`)])) });
});
export const incidentMeta = meta;
export const listIncidentOptions = asyncHandler(async (req,res) => { const result = await service.listIncidentOptions(org(req), req.query, has(req, "supportTickets.manage_incident_options")); send(res,result.data,"Incident options fetched successfully.",200,{pagination:result.pagination}); });
export const getIncidentOption = asyncHandler(async (req,res) => send(res,await service.getIncidentOption(org(req),req.params.id,has(req,"supportTickets.manage_incident_options"))));
export const createIncidentOption = asyncHandler(async (req,res) => { const data=await service.createIncidentOption(org(req),req.user._id,req.body); await audit(req,"support.incident_option.created",data._id); send(res,data,"Incident option created successfully.",201); });
export const updateIncidentOption = asyncHandler(async (req,res) => { const data=await service.updateIncidentOption(org(req),req.user._id,req.params.id,req.body); await audit(req,"support.incident_option.updated",data._id); send(res,data,"Incident option updated successfully."); });
export const updateIncidentStatus = asyncHandler(async (req,res) => { const data=await service.updateIncidentOption(org(req),req.user._id,req.params.id,{isActive:req.body.isActive}); send(res,data,"Incident option status updated successfully."); });
export const reorderIncidentOptions = asyncHandler(async (req,res) => { await Promise.all(req.body.items.map((x) => service.updateIncidentOption(org(req),req.user._id,x.id,{displayOrder:x.displayOrder}))); send(res,{updated:req.body.items.length},"Incident options reordered successfully."); });
export const deleteIncidentOption = asyncHandler(async (req,res) => send(res,await service.deleteIncidentOption(org(req),req.user._id,req.params.id),"Incident option deleted successfully."));

export const createTicket = asyncHandler(async (req,res) => { const data=await service.createTicket(org(req),req.user,req.body,req.files||[]); await audit(req,"support.ticket.created",data.id); send(res,data,"Support ticket raised successfully.",201); });
export const listTickets = asyncHandler(async (req,res) => { const result=await service.listTickets(org(req),req.user,req.query); send(res,result.data,"Support tickets fetched successfully.",200,{pagination:result.pagination}); });
export const getTicket = asyncHandler(async (req,res) => send(res,await service.getTicket(org(req),req.user,req.params.id),"Support ticket fetched successfully."));
export const updateTicket = asyncHandler(async (req,res) => { const data=await service.updateTicket(org(req),req.user,req.params.id,req.body); await audit(req,"support.ticket.updated",req.params.id); send(res,data,"Support ticket updated successfully."); });
export const assignTicket = asyncHandler(async (req,res) => { const data=await service.assignTicket(org(req),req.user,req.params.id,req.body.assignedToId,req.body.reason); await audit(req,"support.ticket.assigned",req.params.id); send(res,data,"Support ticket assignment updated successfully."); });
export const changeStatus = asyncHandler(async (req,res) => { const data=await service.changeStatus(org(req),req.user,req.params.id,req.body.status,req.body.reason,req.body.resolutionSummary); await audit(req,"support.ticket.status_changed",req.params.id); send(res,data,"Support ticket status updated successfully."); });
export const reopen = asyncHandler(async (req,res) => send(res,await service.changeStatus(org(req),req.user,req.params.id,"reopened",req.body.reason),"Support ticket reopened successfully."));
export const overrideSla = asyncHandler(async (req,res) => { const data=await service.overrideSla(org(req),req.user,req.params.id,req.body); await audit(req,"support.ticket.sla_overridden",req.params.id); send(res,data,"Support ticket SLA updated successfully."); });
export const deleteTicket = asyncHandler(async (req,res) => { const data=await service.deleteTicket(org(req),req.user,req.params.id); await audit(req,"support.ticket.deleted",req.params.id); send(res,data,"Support ticket deleted successfully."); });
export const summary = asyncHandler(async (req,res) => send(res,await service.summary(org(req),req.user,req.query)));
export const exportTickets = asyncHandler(async (req,res) => { const csv=await service.exportCsv(org(req),req.user,req.query); res.setHeader("Content-Type","text/csv; charset=utf-8"); res.setHeader("Content-Disposition",'attachment; filename="support-tickets.csv"'); res.status(200).send(csv); });
export const listComments = asyncHandler(async (req,res) => { const result=await service.listComments(org(req),req.user,req.params.id,req.query); send(res,result.data,"Comments fetched successfully.",200,{pagination:result.pagination}); });
export const addComment = asyncHandler(async (req,res) => send(res,await service.addComment(org(req),req.user,req.params.id,req.body,req.files||[]),"Comment added successfully.",201));
export const editComment = asyncHandler(async (req,res) => send(res,await service.editComment(org(req),req.user,req.params.id,req.params.commentId,req.body.body),"Comment updated successfully."));
export const deleteComment = asyncHandler(async (req,res) => send(res,await service.deleteComment(org(req),req.user,req.params.id,req.params.commentId),"Comment deleted successfully."));
export const listActivity = asyncHandler(async (req,res) => { const result=await service.listActivity(org(req),req.user,req.params.id,req.query); send(res,result.data,"Activity fetched successfully.",200,{pagination:result.pagination}); });
export const addAttachments = asyncHandler(async (req,res) => send(res,await service.addTicketAttachments(org(req),req.user,req.params.id,req.files||[]),"Attachments added successfully.",201));
export const deleteAttachment = asyncHandler(async (req,res) => send(res,await service.deleteAttachment(org(req),req.user,req.params.id,req.params.attachmentId),"Attachment deleted successfully."));
export const downloadAttachment = asyncHandler(async (req,res) => { const file=await service.getAttachment(org(req),req.user,req.params.id,req.params.attachmentId); res.redirect(302,file.url); });
