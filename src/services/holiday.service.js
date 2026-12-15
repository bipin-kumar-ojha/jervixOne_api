import mongoose from "mongoose";
import { Holiday } from "../models/holiday.model.js";
import { Location } from "../models/location.model.js";
import { AttendanceSettings } from "../models/attendanceSettings.model.js";
import { ApiError } from "../utils/ApiError.js";
import { addCalendarDays, applicabilityKey, dayOfWeek, daysBetween, isCalendarDate } from "../utils/holiday.util.js";
import { getAttendanceDate } from "../utils/attendance.util.js";

const editable = ["name", "date", "type", "appliesTo", "locationIds", "isPaid", "description", "color", "status"];
const baseFilter = (organizationId) => ({ organizationId, deletedAt: null });
const idString = (value) => value?._id ? String(value._id) : String(value);

const validateLocations = async (organizationId, appliesTo, locationIds) => {
  if (appliesTo === "all") return [];
  const supplied = (locationIds || []).map(String);
  const ids = [...new Set(supplied)].sort();
  if (!ids.length) throw new ApiError(422, "At least one location is required when appliesTo is locations.");
  if (ids.length !== supplied.length) throw new ApiError(422, "locationIds must contain unique IDs.");
  if (ids.some((id) => !mongoose.isValidObjectId(id))) throw new ApiError(404, "One or more locations were not found.");
  const count = await Location.countDocuments({ _id: { $in: ids }, organizationId, status: "active" });
  if (count !== ids.length) throw new ApiError(404, "One or more locations were not found.");
  return ids;
};

const populate = (query) => query
  .populate("locationIds", "name city status")
  .populate("createdBy", "name");

export const serializeHoliday = (record) => {
  const item = record?.toObject ? record.toObject() : { ...record };
  const populatedLocations = (item.locationIds || []).filter((v) => typeof v === "object" && v?._id);
  return {
    id: String(item._id), name: item.name, date: item.date, type: item.type, appliesTo: item.appliesTo,
    locationIds: (item.locationIds || []).map(idString),
    locations: populatedLocations.map((v) => ({ id: String(v._id), name: v.name, city: v.city, status: v.status })),
    isPaid: item.isPaid, description: item.description || "", color: item.color || "", status: item.status,
    createdBy: item.createdBy?._id ? { id: String(item.createdBy._id), name: item.createdBy.name } : { id: idString(item.createdBy), name: null },
    createdAt: new Date(item.createdAt).toISOString(), updatedAt: new Date(item.updatedAt).toISOString(),
  };
};

const normalizedPayload = async (organizationId, input, current = {}) => {
  const data = { ...current };
  editable.forEach((key) => { if (input[key] !== undefined) data[key] = input[key]; });
  if (!isCalendarDate(data.date)) throw new ApiError(422, "Date must use YYYY-MM-DD format and be a valid calendar date.");
  data.locationIds = await validateLocations(organizationId, data.appliesTo, data.locationIds);
  data.applicabilityKey = applicabilityKey(data.appliesTo, data.locationIds);
  return data;
};

const duplicateError = (error) => {
  if (error?.code === 11000) throw new ApiError(409, "A holiday with the same date and applicability already exists.");
  throw error;
};

export const create = async (organizationId, userId, input) => {
  const data = await normalizedPayload(organizationId, input);
  try {
    const holiday = await Holiday.create({ ...data, organizationId, createdBy: userId });
    return serializeHoliday(await populate(Holiday.findById(holiday._id)));
  } catch (error) { duplicateError(error); }
};

export const update = async (organizationId, userId, holidayId, input) => {
  const holiday = await Holiday.findOne({ _id: holidayId, ...baseFilter(organizationId) });
  if (!holiday) throw new ApiError(404, "Holiday not found.");
  const before = holiday.toObject();
  const data = await normalizedPayload(organizationId, input, holiday.toObject());
  editable.forEach((key) => { holiday[key] = data[key]; });
  holiday.applicabilityKey = data.applicabilityKey; holiday.updatedBy = userId;
  try {
    await holiday.save();
    return { before, data: serializeHoliday(await populate(Holiday.findById(holiday._id))) };
  } catch (error) { duplicateError(error); }
};

export const remove = async (organizationId, userId, holidayId) => {
  const record = await Holiday.findOneAndUpdate(
    { _id: holidayId, ...baseFilter(organizationId) },
    { $set: { deletedAt: new Date(), deletedBy: userId, updatedBy: userId }, $unset: { applicabilityKey: 1 } },
    { new: false },
  );
  if (!record) throw new ApiError(404, "Holiday not found.");
  return record.toObject();
};

const dateFilter = (query) => {
  if (query.month) {
    const [year, month] = query.month.split("-").map(Number);
    const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    return { $gte: `${query.month}-01`, $lt: next };
  }
  if (query.year) return { $gte: `${query.year}-01-01`, $lte: `${query.year}-12-31` };
  if (query.startDate || query.endDate) return { ...(query.startDate && { $gte: query.startDate }), ...(query.endDate && { $lte: query.endDate }) };
  return null;
};

const applicabilityFilter = (locationId) => locationId ? { $or: [{ appliesTo: "all" }, { locationIds: locationId }] } : {};
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const validateLocationFilter = async (organizationId, locationId) => {
  if (!locationId) return;
  const exists = await Location.exists({ _id: locationId, organizationId, status: "active" });
  if (!exists) throw new ApiError(404, "Location not found.");
};
export const list = async (organizationId, query) => {
  await validateLocationFilter(organizationId, query.locationId);
  const page = Number(query.page || 1); const limit = Math.min(Number(query.limit || 50), 100);
  const filter = { ...baseFilter(organizationId), status: query.status || "active", ...applicabilityFilter(query.locationId) };
  const range = dateFilter(query); if (range) filter.date = range;
  if (query.type) filter.type = query.type;
  if (query.search) {
    const search = escapeRegex(query.search);
    filter.$and = [{ $or: [{ name: { $regex: search, $options: "i" } }, { description: { $regex: search, $options: "i" } }] }];
  }
  const sortField = query.sort || "date"; const order = query.order === "desc" ? -1 : 1;
  const [items, total] = await Promise.all([
    populate(Holiday.find(filter).sort({ [sortField]: order, _id: order }).skip((page - 1) * limit).limit(limit)),
    Holiday.countDocuments(filter),
  ]);
  return { data: items.map(serializeHoliday), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};

export const getOne = async (organizationId, id) => {
  const record = await populate(Holiday.findOne({ _id: id, ...baseFilter(organizationId) }));
  if (!record) throw new ApiError(404, "Holiday not found.");
  return serializeHoliday(record);
};

const applicableActive = (organizationId, locationId, from, to) => ({
  ...baseFilter(organizationId), status: "active", date: { $gte: from, $lte: to }, ...applicabilityFilter(locationId),
});

export const upcoming = async (organizationId, query) => {
  await validateLocationFilter(organizationId, query.locationId);
  const settings = await AttendanceSettings.findOne({ organizationId }).lean();
  const from = query.from || getAttendanceDate(new Date(), settings?.timezone || "Asia/Kolkata");
  const records = await populate(Holiday.find(applicableActive(organizationId, query.locationId, from, addCalendarDays(from, Number(query.days || 90)))).sort({ date: 1 }).limit(Number(query.limit || 10)));
  return records.map((record) => ({ ...serializeHoliday(record), dayOfWeek: dayOfWeek(record.date) }));
};

export const summary = async (organizationId, query) => {
  await validateLocationFilter(organizationId, query.locationId);
  const settings = await AttendanceSettings.findOne({ organizationId }).lean();
  const from = query.from || getAttendanceDate(new Date(), settings?.timezone || "Asia/Kolkata");
  const year = Number(query.year || from.slice(0, 4)); const start = `${year}-01-01`; const end = `${year}-12-31`;
  const filter = { ...baseFilter(organizationId), status: "active", date: { $gte: start, $lte: end }, ...applicabilityFilter(query.locationId) };
  const [totalHolidays, upcomingHolidays, next, officeLocations] = await Promise.all([
    Holiday.countDocuments(filter), Holiday.countDocuments({ ...filter, date: { $gte: from > start ? from : start, $lte: end } }),
    populate(Holiday.findOne({ ...filter, date: { $gte: from > start ? from : start, $lte: end } }).sort({ date: 1 })),
    Location.countDocuments({ organizationId, status: "active" }),
  ]);
  const nextHoliday = next ? { ...serializeHoliday(next), daysUntil: daysBetween(from, next.date) } : null;
  return { year, totalHolidays, upcomingHolidays, officeLocations, nextHoliday };
};

export const meta = async (organizationId) => ({
  types: [{ value: "company", label: "Company holiday" }, { value: "optional", label: "Optional holiday" }, { value: "regional", label: "Regional holiday" }],
  locations: (await Location.find({ organizationId, status: "active" }).select("name city status").sort({ name: 1 }).lean()).map((v) => ({ id: String(v._id), name: v.name, city: v.city, status: v.status })),
  defaults: { type: "company", appliesTo: "all", isPaid: true, status: "active" },
});

export const attendanceHolidays = async (organizationId, locationId, from, to) => {
  const filter = applicableActive(organizationId, locationId, from, to);
  if (!locationId) filter.appliesTo = "all";
  const records = await Holiday.find(filter).select("name date type appliesTo locationIds isPaid").sort({ date: 1 }).lean();
  return records.map((item) => ({
    id: String(item._id), name: item.name, date: item.date, type: item.type, appliesTo: item.appliesTo,
    locationIds: item.locationIds.map(String), isPaid: item.isPaid,
  }));
};
