import mongoose from "mongoose";
import cloudinary from "../config/cloudinary.config.js";
import streamifier from "streamifier";
import { ApiError } from "../utils/ApiError.js";
import { IncidentOption } from "../models/incidentOption.model.js";
import { SupportTicket, SUPPORT_STATUSES, SUPPORT_TRANSITIONS } from "../models/supportTicket.model.js";
import { SupportTicketCounter } from "../models/supportTicketCounter.model.js";
import { SupportTicketActivity } from "../models/supportTicketActivity.model.js";
import { SupportTicketComment } from "../models/supportTicketComment.model.js";
import { SupportTicketAttachment } from "../models/supportTicketAttachment.model.js";
import { User } from "../models/user.model.js";
import { Department } from "../models/department.model.js";
import { Location } from "../models/location.model.js";
import Organization from "../models/organization.model.js";
import { calculateDueAt, cleanText, csvValue, getSlaMetrics } from "../utils/supportTicket.util.js";

const base = (organizationId) => ({ organizationId, deletedAt: null });
const has = (user, permission) => Boolean(user.role?.isSystem || String(user.role?.name).toLowerCase() === "super admin" || user.role?.permissions?.includes(permission));
export const canViewAll = (user) => has(user, "supportTickets.view_all");
export const accessFilter = (user) => canViewAll(user) ? {} : { $or: [{ raisedById: user._id }, { assignedToId: user._id }, { watchers: user._id }] };
const actor = async (id) => User.findById(id).select("name email").lean();
const activity = async (ticket, user, action, message, metadata = {}, visibility = "public") => {
  const who = user?._id ? await actor(user._id) : null;
  return SupportTicketActivity.create({ organizationId: ticket.organizationId, ticketId: ticket._id, actorId: user?._id || null, actorSnapshot: who || {}, action, message, metadata, visibility });
};
const ticketOr404 = async (organizationId, id, user, unrestricted = false) => {
  const ticket = await SupportTicket.findOne({ ...base(organizationId), _id: id, ...(unrestricted ? {} : accessFilter(user)) });
  if (!ticket) throw new ApiError(404, "Support ticket not found.");
  return ticket;
};
const serialize = (ticket) => {
  const t = ticket.toObject ? ticket.toObject() : ticket;
  return {
    id: t._id, ticketNumber: t.ticketNumber, subject: t.subject, description: t.description,
    status: t.status, priority: t.priority,
    incidentOption: { id: t.incidentOptionId, ...t.incidentSnapshot },
    raisedBy: { id: t.raisedById, ...t.raisedBySnapshot },
    assignedTo: t.assignedToId ? { id: t.assignedToId, ...t.assignedToSnapshot } : null,
    department: t.departmentId ? { id: t.departmentId, name: t.incidentSnapshot?.departmentName } : null,
    location: t.locationId ? { id: t.locationId, ...t.locationSnapshot } : null,
    device: t.device, watchers: t.watchers, dueAt: t.dueAt, resolvedAt: t.resolvedAt,
    resolutionMinutes: t.resolutionMinutes, resolutionSummary: t.resolutionSummary,
    lastActivityAt: t.lastActivityAt, createdAt: t.createdAt, updatedAt: t.updatedAt,
    ...getSlaMetrics(t),
  };
};

export const listIncidentOptions = async (organizationId, query, admin = false) => {
  const page = Math.max(1, Number(query.page) || 1), limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const filter = { ...base(organizationId) };
  if (!admin) Object.assign(filter, { isActive: true, employeeVisible: true });
  else if (query.status !== "all") filter.isActive = query.status !== "inactive";
  if (query.search) filter.$or = ["name", "code", "description"].map((key) => ({ [key]: { $regex: cleanText(query.search), $options: "i" } }));
  if (query.departmentId) filter.departmentId = query.departmentId;
  if (query.priority) filter.defaultPriority = query.priority;
  const sortKey = ["name", "displayOrder", "createdAt", "updatedAt"].includes(query.sort) ? query.sort : "displayOrder";
  const [rows, total] = await Promise.all([
    IncidentOption.find(filter).sort({ [sortKey]: query.order === "desc" ? -1 : 1 }).skip((page - 1) * limit).limit(limit).lean(),
    IncidentOption.countDocuments(filter),
  ]);
  const counts = await SupportTicket.aggregate([{ $match: { organizationId: new mongoose.Types.ObjectId(String(organizationId)), deletedAt: null, status: { $nin: ["resolved", "closed", "cancelled"] } } }, { $group: { _id: "$incidentOptionId", count: { $sum: 1 } } }]);
  const countMap = new Map(counts.map((x) => [String(x._id), x.count]));
  return { data: rows.map((x) => ({ ...x, id: x._id, activeTickets: countMap.get(String(x._id)) || 0 })), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};
export const getIncidentOption = async (organizationId, id, admin = false) => {
  const value = await IncidentOption.findOne({ ...base(organizationId), _id: id, ...(admin ? {} : { isActive: true, employeeVisible: true }) }).lean();
  if (!value) throw new ApiError(404, "Incident option not found.");
  return { ...value, id: value._id };
};
const validateRefs = async (organizationId, payload) => {
  let department = null;
  if (payload.departmentId) {
    department = await Department.findOne({ _id: payload.departmentId, organizationId }).select("name").lean();
    if (!department) throw new ApiError(404, "Department not found.");
  }
  if (payload.defaultAssigneeId) {
    const assignee = await User.findOne({ _id: payload.defaultAssigneeId, organizationId, isDeleted: false, isActive: true });
    if (!assignee) throw new ApiError(404, "Default assignee not found.");
  }
  return department;
};
export const createIncidentOption = async (organizationId, userId, payload) => {
  const department = await validateRefs(organizationId, payload);
  try {
    return await IncidentOption.create({ ...payload, name: cleanText(payload.name), description: cleanText(payload.description), organizationId, departmentName: department?.name || "", createdBy: userId });
  } catch (error) {
    if (error?.code === 11000) throw new ApiError(409, "Incident option code already exists.");
    throw error;
  }
};
export const updateIncidentOption = async (organizationId, userId, id, payload) => {
  const option = await IncidentOption.findOne(base(organizationId)).where("_id").equals(id);
  if (!option) throw new ApiError(404, "Incident option not found.");
  const department = await validateRefs(organizationId, payload);
  Object.assign(option, payload, department ? { departmentName: department.name } : {}, { updatedBy: userId });
  try { await option.save(); } catch (error) { if (error?.code === 11000) throw new ApiError(409, "Incident option code already exists."); throw error; }
  return option;
};
export const deleteIncidentOption = async (organizationId, userId, id) => {
  const option = await IncidentOption.findOneAndUpdate({ ...base(organizationId), _id: id }, { deletedAt: new Date(), deletedBy: userId, isActive: false }, { new: true });
  if (!option) throw new ApiError(404, "Incident option not found.");
  return { id };
};

export const createTicket = async (organizationId, user, payload, files = []) => {
  const [option, requester, org, location] = await Promise.all([
    IncidentOption.findOne({ ...base(organizationId), _id: payload.incidentOptionId, isActive: true }),
    User.findOne({ _id: user._id, organizationId }).select("name email").lean(),
    Organization.findById(organizationId).select("orgCode").lean(),
    payload.locationId ? Location.findOne({ _id: payload.locationId, organizationId, status: "active" }).lean() : null,
  ]);
  if (!option) throw new ApiError(404, "Active incident option not found.");
  if (payload.locationId && !location) throw new ApiError(404, "Location not found.");
  let assignee = null;
  if (option.defaultAssigneeId) assignee = await User.findOne({ _id: option.defaultAssigneeId, organizationId, isActive: true, isDeleted: false }).select("name email").lean();
  const counter = await SupportTicketCounter.findOneAndUpdate(
    { organizationId },
    [{ $set: { organizationId, sequence: { $add: [{ $ifNull: ["$sequence", 1000] }, 1] } } }],
    { upsert: true, new: true, updatePipeline: true },
  );
  const prefix = String(org?.orgCode || "JRX").replace(/[^A-Za-z0-9]/g, "").toUpperCase() || "JRX";
  const now = new Date(), slaMinutes = option.slaMinutes;
  const ticket = await SupportTicket.create({
    organizationId, ticketNumber: `${prefix}-${counter.sequence}`, incidentOptionId: option._id,
    incidentSnapshot: { name: option.name, description: option.description, departmentId: option.departmentId, departmentName: option.departmentName, defaultPriority: option.defaultPriority, slaMinutes, icon: option.icon, color: option.color },
    subject: cleanText(payload.subject), description: cleanText(payload.description),
    priority: has(user, "supportTickets.update") && payload.priority ? payload.priority : option.defaultPriority, status: assignee ? "assigned" : "open",
    raisedById: user._id, raisedBySnapshot: requester || { email: user.email },
    assignedToId: assignee?._id || null, assignedToSnapshot: assignee || {},
    departmentId: option.departmentId, locationId: location?._id || null, locationSnapshot: location ? { name: location.name, city: location.city } : {},
    device: cleanText(payload.device), slaMinutes, slaStartedAt: now, dueAt: calculateDueAt(now, slaMinutes),
    lastActivityAt: now, createdBy: user._id,
  });
  await activity(ticket, user, "ticket_created", `Ticket ${ticket.ticketNumber} was created.`);
  if (assignee) await activity(ticket, user, "assigned", `Ticket assigned to ${assignee.name}.`, { to: assignee._id });
  if (files.length) await addAttachments(organizationId, ticket, user, files);
  return serialize(ticket);
};

const filters = (query) => {
  const f = {};
  if (query.status) f.status = { $in: String(query.status).split(",") };
  for (const key of ["priority", "incidentOptionId", "departmentId", "locationId", "raisedById", "assignedToId"]) if (query[key]) f[key] = query[key];
  if (query.assignee === "unassigned") f.assignedToId = null;
  if (query.from || query.to) f.createdAt = { ...(query.from && { $gte: new Date(query.from) }), ...(query.to && { $lte: new Date(query.to) }) };
  if (query.search) f.$or = ["ticketNumber", "subject", "description", "raisedBySnapshot.name", "assignedToSnapshot.name"].map((key) => ({ [key]: { $regex: cleanText(query.search), $options: "i" } }));
  return f;
};
export const listTickets = async (organizationId, user, query) => {
  const page = Math.max(1, Number(query.page) || 1), limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  let scope = accessFilter(user);
  if (query.scope === "all" && !canViewAll(user)) throw new ApiError(403, "Organization-wide ticket access is not permitted.");
  if (query.scope === "mine") scope = { raisedById: user._id };
  if (query.scope === "assigned" || query.assignee === "me") scope = { assignedToId: user._id };
  const filter = { $and: [base(organizationId), scope, filters(query)] };
  const sort = ["createdAt","updatedAt","dueAt","priority","ticketNumber","lastActivityAt"].includes(query.sort) ? query.sort : "lastActivityAt";
  const [rows, total] = await Promise.all([SupportTicket.find(filter).sort({ [sort]: query.order === "asc" ? 1 : -1 }).skip((page - 1) * limit).limit(limit), SupportTicket.countDocuments(filter)]);
  let data = rows.map(serialize);
  if (query.slaStatus) data = data.filter((x) => x.slaStatus === query.slaStatus);
  return { data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};
export const getTicket = async (organizationId, user, id) => {
  const ticket = await ticketOr404(organizationId, id, user);
  const internal = has(user, "supportTickets.internal_note");
  const [attachments, activities] = await Promise.all([
    SupportTicketAttachment.find({ ...base(organizationId), ticketId: ticket._id }).select("-storageKey").lean(),
    SupportTicketActivity.find({ organizationId, ticketId: ticket._id, ...(internal ? {} : { visibility: "public" }) }).sort({ createdAt: 1 }).lean(),
  ]);
  return { ...serialize(ticket), sla: { minutes: ticket.slaMinutes, startedAt: ticket.slaStartedAt, dueAt: ticket.dueAt, ...getSlaMetrics(ticket), override: ticket.slaOverride }, attachments, activity: activities, allowedTransitions: has(user, "supportTickets.change_status") ? SUPPORT_TRANSITIONS[ticket.status] : [], capabilities: {
    canEdit: has(user, "supportTickets.update"), canAssign: has(user, "supportTickets.assign"), canChangeStatus: has(user, "supportTickets.change_status"),
    canComment: has(user, "supportTickets.comment"), canAddInternalNote: internal, canEditSla: has(user, "supportTickets.edit_sla"), canDelete: has(user, "supportTickets.delete"),
  } };
};
export const updateTicket = async (organizationId, user, id, payload) => {
  const ticket = await ticketOr404(organizationId, id, user, true);
  if (payload.locationId) {
    const location = await Location.findOne({ _id: payload.locationId, organizationId });
    if (!location) throw new ApiError(404, "Location not found.");
    ticket.locationId = location._id; ticket.locationSnapshot = { name: location.name, city: location.city };
  }
  if (payload.watchers) {
    const count = await User.countDocuments({ _id: { $in: payload.watchers }, organizationId, isDeleted: false });
    if (count !== new Set(payload.watchers).size) throw new ApiError(404, "One or more watchers were not found.");
  }
  const oldPriority = ticket.priority;
  for (const key of ["subject","description","priority","device","watchers"]) if (payload[key] !== undefined) ticket[key] = typeof payload[key] === "string" ? cleanText(payload[key]) : payload[key];
  ticket.updatedBy = user._id; ticket.lastActivityAt = new Date(); await ticket.save();
  await activity(ticket, user, oldPriority !== ticket.priority ? "priority_changed" : "ticket_updated", "Ticket details were updated.", { from: oldPriority, to: ticket.priority });
  return serialize(ticket);
};
export const assignTicket = async (organizationId, user, id, assignedToId, reason) => {
  const ticket = await ticketOr404(organizationId, id, user, true);
  const previous = ticket.assignedToId;
  let assignee = null;
  if (assignedToId) {
    assignee = await User.findOne({ _id: assignedToId, organizationId, isActive: true, isDeleted: false }).select("name email").lean();
    if (!assignee) throw new ApiError(404, "Assignee not found.");
  }
  ticket.assignedToId = assignee?._id || null; ticket.assignedToSnapshot = assignee || {};
  if (assignee && ticket.status === "open") ticket.status = "assigned";
  ticket.updatedBy = user._id; ticket.lastActivityAt = new Date(); await ticket.save();
  await activity(ticket, user, previous ? "reassigned" : "assigned", assignee ? `Ticket assigned to ${assignee.name}.` : "Ticket was unassigned.", { from: previous, to: assignee?._id, reason });
  return serialize(ticket);
};
export const changeStatus = async (organizationId, user, id, next, reason, resolutionSummary) => {
  const ticket = await ticketOr404(organizationId, id, user, true);
  if (!SUPPORT_TRANSITIONS[ticket.status]?.includes(next)) throw new ApiError(409, `Cannot change status from ${ticket.status} to ${next}.`);
  const previous = ticket.status, now = new Date();
  ticket.status = next; ticket.updatedBy = user._id; ticket.lastActivityAt = now;
  if (next === "resolved") { ticket.resolvedAt = now; ticket.resolutionMinutes = Math.max(0, Math.floor((now - ticket.slaStartedAt) / 60000)); ticket.resolutionSummary = cleanText(resolutionSummary); }
  if (next === "closed") ticket.closedAt = now;
  if (next === "cancelled") ticket.cancelledAt = now;
  if (next === "reopened") { ticket.resolvedAt = null; ticket.closedAt = null; ticket.cancelledAt = null; ticket.resolutionMinutes = null; }
  if (!ticket.firstResponseAt && ticket.raisedById.toString() !== user._id.toString()) ticket.firstResponseAt = now;
  await ticket.save();
  const action = ["resolved","closed","reopened","cancelled"].includes(next) ? next : "status_changed";
  await activity(ticket, user, action, `Status changed from ${previous} to ${next}.`, { from: previous, to: next, reason });
  return serialize(ticket);
};
export const overrideSla = async (organizationId, user, id, payload) => {
  const ticket = await ticketOr404(organizationId, id, user, true);
  const previous = ticket.dueAt, next = payload.dueAt ? new Date(payload.dueAt) : calculateDueAt(ticket.slaStartedAt, payload.slaMinutes);
  if (next <= ticket.slaStartedAt) throw new ApiError(400, "SLA deadline must be after the SLA start.");
  if (payload.slaMinutes) ticket.slaMinutes = payload.slaMinutes;
  ticket.dueAt = next; ticket.slaOverride = { isOverridden: true, previousDueAt: previous, newDueAt: next, reason: cleanText(payload.reason), changedById: user._id, changedAt: new Date() };
  ticket.isSlaBreached = false; ticket.slaBreachedAt = null; ticket.updatedBy = user._id; ticket.lastActivityAt = new Date(); await ticket.save();
  await activity(ticket, user, "sla_overridden", "SLA deadline was changed.", { from: previous, to: next, reason: payload.reason }, "internal");
  return serialize(ticket);
};
export const deleteTicket = async (organizationId, user, id) => {
  const ticket = await ticketOr404(organizationId, id, user, true);
  ticket.deletedAt = new Date(); ticket.deletedBy = user._id; await ticket.save(); return { id };
};

export const listComments = async (organizationId, user, ticketId, query) => {
  await ticketOr404(organizationId, ticketId, user);
  const page = Math.max(1, Number(query.page) || 1), limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const filter = { ...base(organizationId), ticketId, ...(!has(user, "supportTickets.internal_note") && { type: "public_comment" }) };
  if (query.type && query.type !== "all") {
    if (query.type === "internal_note" && !has(user, "supportTickets.internal_note")) throw new ApiError(403, "Internal notes are not permitted.");
    filter.type = query.type;
  }
  const [data, total] = await Promise.all([SupportTicketComment.find(filter).sort({ createdAt: query.order === "asc" ? 1 : -1 }).skip((page - 1) * limit).limit(limit).lean(), SupportTicketComment.countDocuments(filter)]);
  return { data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};
export const addComment = async (organizationId, user, ticketId, payload, files = []) => {
  const ticket = await ticketOr404(organizationId, ticketId, user);
  const type = payload.type || "public_comment";
  if (type === "internal_note" && !has(user, "supportTickets.internal_note")) throw new ApiError(403, "Internal notes are not permitted.");
  const who = await actor(user._id);
  const comment = await SupportTicketComment.create({ organizationId, ticketId, authorId: user._id, authorSnapshot: who || {}, type, body: cleanText(payload.body) });
  if (files.length) { const saved = await addAttachments(organizationId, ticket, user, files, comment._id); comment.attachmentIds = saved.map((x) => x._id); await comment.save(); }
  if (!ticket.firstResponseAt && ticket.raisedById.toString() !== user._id.toString()) ticket.firstResponseAt = new Date();
  ticket.lastActivityAt = new Date(); await ticket.save();
  await activity(ticket, user, type === "internal_note" ? "internal_note_added" : "comment_added", type === "internal_note" ? "An internal note was added." : "A public comment was added.", { relatedEntityId: comment._id }, type === "internal_note" ? "internal" : "public");
  return comment;
};
export const editComment = async (organizationId, user, ticketId, commentId, body) => {
  await ticketOr404(organizationId, ticketId, user);
  const comment = await SupportTicketComment.findOne({ ...base(organizationId), _id: commentId, ticketId });
  if (!comment) throw new ApiError(404, "Comment not found.");
  if (comment.authorId.toString() !== user._id.toString() && !has(user, "supportTickets.update")) throw new ApiError(403, "You cannot edit this comment.");
  comment.body = cleanText(body); comment.isEdited = true; comment.editedAt = new Date(); await comment.save(); return comment;
};
export const deleteComment = async (organizationId, user, ticketId, commentId) => {
  await ticketOr404(organizationId, ticketId, user);
  const comment = await SupportTicketComment.findOne({ ...base(organizationId), _id: commentId, ticketId });
  if (!comment) throw new ApiError(404, "Comment not found.");
  if (comment.authorId.toString() !== user._id.toString() && !has(user, "supportTickets.update")) throw new ApiError(403, "You cannot delete this comment.");
  comment.deletedAt = new Date(); comment.deletedBy = user._id; await comment.save(); return { id: commentId };
};
export const listActivity = async (organizationId, user, ticketId, query) => {
  await ticketOr404(organizationId, ticketId, user);
  const page = Math.max(1, Number(query.page) || 1), limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const filter = { organizationId, ticketId, ...(!has(user, "supportTickets.internal_note") && { visibility: "public" }) };
  if (query.visibility && query.visibility !== "all") {
    if (query.visibility === "internal" && !has(user, "supportTickets.internal_note")) throw new ApiError(403, "Internal activity is not permitted.");
    filter.visibility = query.visibility;
  }
  const [data, total] = await Promise.all([SupportTicketActivity.find(filter).sort({ createdAt: query.order === "asc" ? 1 : -1 }).skip((page - 1) * limit).limit(limit).lean(), SupportTicketActivity.countDocuments(filter)]);
  return { data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};
const uploadFile = (file, organizationId) => new Promise((resolve, reject) => {
  const stream = cloudinary.uploader.upload_stream({ folder: `jervix/support/${organizationId}`, resource_type: "auto", use_filename: false, unique_filename: true }, (error, result) => error ? reject(error) : resolve(result));
  streamifier.createReadStream(file.buffer).pipe(stream);
});
export const addAttachments = async (organizationId, ticket, user, files, commentId = null) => {
  const saved = [];
  for (const file of files) {
    const uploaded = await uploadFile(file, organizationId);
    saved.push(await SupportTicketAttachment.create({ organizationId, ticketId: ticket._id, commentId, originalName: file.originalname.replace(/[^\w.\- ]/g, "_"), storageKey: uploaded.public_id, url: uploaded.secure_url, mimeType: file.mimetype, size: file.size, uploadedBy: user._id }));
  }
  ticket.attachmentIds.push(...saved.map((x) => x._id)); ticket.lastActivityAt = new Date(); await ticket.save();
  await activity(ticket, user, "attachment_added", `${saved.length} attachment(s) added.`, { relatedEntityId: commentId });
  return saved;
};
export const addTicketAttachments = async (organizationId, user, ticketId, files) => {
  const ticket = await ticketOr404(organizationId, ticketId, user);
  if (!files.length) throw new ApiError(400, "At least one attachment is required.");
  return addAttachments(organizationId, ticket, user, files);
};
export const getAttachment = async (organizationId, user, ticketId, attachmentId) => {
  await ticketOr404(organizationId, ticketId, user);
  const attachment = await SupportTicketAttachment.findOne({ ...base(organizationId), _id: attachmentId, ticketId }).lean();
  if (!attachment) throw new ApiError(404, "Attachment not found.");
  return attachment;
};
export const deleteAttachment = async (organizationId, user, ticketId, attachmentId) => {
  const ticket = await ticketOr404(organizationId, ticketId, user);
  const attachment = await SupportTicketAttachment.findOne({ ...base(organizationId), _id: attachmentId, ticketId });
  if (!attachment) throw new ApiError(404, "Attachment not found.");
  if (attachment.uploadedBy.toString() !== user._id.toString() && !has(user, "supportTickets.update")) throw new ApiError(403, "You cannot delete this attachment.");
  attachment.deletedAt = new Date(); attachment.deletedBy = user._id; await attachment.save();
  ticket.attachmentIds.pull(attachment._id); ticket.lastActivityAt = new Date(); await ticket.save();
  await activity(ticket, user, "attachment_removed", "An attachment was removed.", { relatedEntityId: attachment._id });
  return { id: attachmentId };
};
export const summary = async (organizationId, user, query) => {
  if (query.scope === "all" && !canViewAll(user)) throw new ApiError(403, "Organization-wide ticket access is not permitted.");
  const scope = query.scope === "mine" ? { raisedById: user._id } : query.scope === "assigned" ? { assignedToId: user._id } : accessFilter(user);
  const rows = await SupportTicket.find({ $and: [base(organizationId), scope, filters(query)] }).lean();
  const month = new Date(); month.setUTCDate(1); month.setUTCHours(0,0,0,0);
  const resolutions = rows.filter((x) => x.resolutionMinutes != null), responses = rows.filter((x) => x.firstResponseAt);
  const avg = resolutions.length ? Math.round(resolutions.reduce((n,x) => n + x.resolutionMinutes, 0) / resolutions.length) : 0;
  const resolved = rows.filter((x) => x.resolvedAt);
  return { totalTickets: rows.length, createdThisMonth: rows.filter((x) => x.createdAt >= month).length, openTickets: rows.filter((x) => x.status === "open").length, assignedTickets: rows.filter((x) => x.status === "assigned").length, inProgressTickets: rows.filter((x) => x.status === "in_progress").length, waitingTickets: rows.filter((x) => x.status.startsWith("waiting_")).length, resolvedTickets: rows.filter((x) => x.status === "resolved").length, closedTickets: rows.filter((x) => x.status === "closed").length, dueToday: rows.filter((x) => new Date(x.dueAt).toDateString() === new Date().toDateString()).length, overdueTickets: rows.filter((x) => !x.resolvedAt && x.dueAt < new Date()).length, slaCompliancePercent: resolved.length ? Math.round(resolved.filter((x) => x.resolvedAt <= x.dueAt).length / resolved.length * 100) : 100, averageFirstResponseMinutes: responses.length ? Math.round(responses.reduce((n,x) => n + (x.firstResponseAt - x.createdAt) / 60000, 0) / responses.length) : 0, averageResolutionMinutes: avg, averageResolutionDisplay: `${Math.floor(avg / 60)}h ${avg % 60}m` };
};
export const exportCsv = async (organizationId, user, query) => {
  const result = await listTickets(organizationId, user, { ...query, page: 1, limit: 100 });
  const columns = ["Ticket number","Subject","Incident option","Department","Priority","Status","Raised by","Assigned to","Location","Created at","Due at","Resolved at","SLA status","Resolution time","Resolved within SLA"];
  return [columns.map(csvValue).join(","), ...result.data.map((x) => [x.ticketNumber,x.subject,x.incidentOption.name,x.department?.name,x.priority,x.status,x.raisedBy.name,x.assignedTo?.name,x.location?.name,x.createdAt,x.dueAt,x.resolvedAt,x.slaStatus,x.resolutionMinutes,x.resolvedWithinSla].map(csvValue).join(","))].join("\n");
};
export const markSlaBreaches = async (now = new Date()) => {
  const tickets = await SupportTicket.find({ deletedAt: null, resolvedAt: null, dueAt: { $lt: now }, isSlaBreached: false, status: { $nin: ["closed","cancelled"] } });
  for (const ticket of tickets) {
    const updated = await SupportTicket.findOneAndUpdate({ _id: ticket._id, isSlaBreached: false }, { isSlaBreached: true, slaBreachedAt: now });
    if (updated) await activity(ticket, null, "sla_breached", "The SLA deadline was breached.", {}, "internal");
  }
  return tickets.length;
};
