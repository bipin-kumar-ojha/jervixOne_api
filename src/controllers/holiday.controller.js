import { ApiError } from "../utils/ApiError.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { logAudit } from "../services/audit.service.js";
import * as holidays from "../services/holiday.service.js";

const organizationId = (req) => {
  if (!req.user?.organizationId) throw new ApiError(400, "No organization linked to your account.");
  return req.user.organizationId;
};
const send = (res, data, message, status = 200, extra = {}) => res.status(status).json({ success: true, ...(message && { message }), data, ...extra });

export const list = asyncHandler(async (req, res) => {
  const result = await holidays.list(organizationId(req), req.query);
  send(res, result.data, "Holidays fetched successfully.", 200, { pagination: result.pagination });
});
export const summary = asyncHandler(async (req, res) => send(res, await holidays.summary(organizationId(req), req.query)));
export const upcoming = asyncHandler(async (req, res) => send(res, await holidays.upcoming(organizationId(req), req.query)));
export const meta = asyncHandler(async (req, res) => send(res, await holidays.meta(organizationId(req))));
export const getOne = asyncHandler(async (req, res) => send(res, await holidays.getOne(organizationId(req), req.params.id), "Holiday fetched successfully."));

export const create = asyncHandler(async (req, res) => {
  const orgId = organizationId(req);
  const data = await holidays.create(orgId, req.user._id, req.body);
  await logAudit({ userId: req.user._id, organizationId: orgId, action: "holiday.created", resource: "holiday", resourceId: data.id, metadata: { after: data }, req });
  send(res, data, "Holiday created successfully.", 201);
});

export const update = asyncHandler(async (req, res) => {
  const orgId = organizationId(req);
  const result = await holidays.update(orgId, req.user._id, req.params.id, req.body);
  const changedFields = Object.keys(req.body);
  await logAudit({ userId: req.user._id, organizationId: orgId, action: "holiday.updated", resource: "holiday", resourceId: req.params.id, metadata: { changedFields, before: result.before, after: result.data }, req });
  send(res, result.data, "Holiday updated successfully.");
});

export const remove = asyncHandler(async (req, res) => {
  const orgId = organizationId(req);
  const before = await holidays.remove(orgId, req.user._id, req.params.id);
  await logAudit({ userId: req.user._id, organizationId: orgId, action: "holiday.deleted", resource: "holiday", resourceId: req.params.id, metadata: { before }, req });
  send(res, { id: req.params.id }, "Holiday deleted successfully.");
});
