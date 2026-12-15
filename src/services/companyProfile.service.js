import mongoose from "mongoose";
import streamifier from "streamifier";
import cloudinary from "../config/cloudinary.config.js";
import Organization from "../models/organization.model.js";
import { Location } from "../models/location.model.js";
import { Employee } from "../models/employee.model.js";
import { Holiday } from "../models/holiday.model.js";
import { SupportTicket } from "../models/supportTicket.model.js";
import { ApiError } from "../utils/ApiError.js";

const locationBase = (organizationId) => ({ organizationId, deletedAt: null });
const has = (user, permission) => Boolean(user.role?.isSystem || String(user.role?.name).toLowerCase() === "super admin" || user.role?.permissions?.includes(permission));
const locationJson = (value) => {
  if (!value) return null;
  const item = value.toObject ? value.toObject() : value;
  return { ...item, id: String(item._id) };
};
const profileJson = async (organizationId, user) => {
  const org = await Organization.findById(organizationId).lean();
  if (!org) throw new ApiError(404, "Organization not found.");
  const locations = await Location.find(locationBase(organizationId)).sort({ isHeadOffice: -1, name: 1 }).lean();
  const data = {
    ...org,
    id: String(org._id),
    subscriptionExpiresAt: org.subscriptionExpiresAt || org.expiresAt || null,
    headOffice: locationJson(locations.find((item) => String(item._id) === String(org.headOfficeLocationId)) || locations.find((item) => item.isHeadOffice)),
    locations: locations.map(locationJson),
  };
  delete data.logoStorageKey;
  delete data.coverImageStorageKey;
  delete data.activationCode;
  delete data.activationCodeUsed;
  if (!has(user, "companyProfile.view_legal")) {
    delete data.registrationNumber;
    delete data.gstNumber;
    delete data.panNumber;
  }
  return data;
};

export const getProfile = profileJson;
export const updateProfile = async (organizationId, user, payload) => {
  const org = await Organization.findById(organizationId);
  if (!org) throw new ApiError(404, "Organization not found.");
  Object.assign(org, payload, { updatedBy: user._id });
  await org.save();
  return profileJson(organizationId, user);
};
export const updateLegal = async (organizationId, user, payload) => {
  const normalized = {
    ...payload,
    ...(payload.gstNumber !== undefined && { gstNumber: payload.gstNumber.toUpperCase() }),
    ...(payload.panNumber !== undefined && { panNumber: payload.panNumber.toUpperCase() }),
  };
  const org = await Organization.findByIdAndUpdate(organizationId, { ...normalized, updatedBy: user._id }, { new: true, runValidators: true });
  if (!org) throw new ApiError(404, "Organization not found.");
  return profileJson(organizationId, user);
};
export const updateBranding = async (organizationId, user, payload) => {
  const org = await Organization.findByIdAndUpdate(organizationId, { ...payload, updatedBy: user._id }, { new: true, runValidators: true });
  if (!org) throw new ApiError(404, "Organization not found.");
  return { primaryColor: org.primaryColor, darkColor: org.darkColor, lightColor: org.lightColor };
};

const uploadAsset = (organizationId, kind, file) => new Promise((resolve, reject) => {
  const stream = cloudinary.uploader.upload_stream({
    folder: `jervix/organizations/${organizationId}/${kind}`,
    resource_type: "image",
    use_filename: false,
    unique_filename: true,
    overwrite: false,
  }, (error, result) => error ? reject(error) : resolve(result));
  streamifier.createReadStream(file.buffer).pipe(stream);
});
export const replaceAsset = async (organizationId, user, kind, file) => {
  if (!file) throw new ApiError(400, "Image file is required.");
  const org = await Organization.findById(organizationId).select("+logoStorageKey +coverImageStorageKey");
  if (!org) throw new ApiError(404, "Organization not found.");
  const uploaded = await uploadAsset(organizationId, kind, file);
  const urlField = kind === "logo" ? "logoUrl" : "coverImageUrl";
  const keyField = kind === "logo" ? "logoStorageKey" : "coverImageStorageKey";
  const previousKey = org[keyField];
  org[urlField] = uploaded.secure_url;
  org[keyField] = uploaded.public_id;
  org.updatedBy = user._id;
  try {
    await org.save();
  } catch (error) {
    await cloudinary.uploader.destroy(uploaded.public_id, { resource_type: "image" }).catch(() => {});
    throw error;
  }
  if (previousKey) await cloudinary.uploader.destroy(previousKey, { resource_type: "image" }).catch((error) => console.error("Previous company asset cleanup failed:", error.message));
  return { [urlField]: org[urlField] };
};
export const deleteAsset = async (organizationId, user, kind) => {
  const org = await Organization.findById(organizationId).select("+logoStorageKey +coverImageStorageKey");
  if (!org) throw new ApiError(404, "Organization not found.");
  const urlField = kind === "logo" ? "logoUrl" : "coverImageUrl";
  const keyField = kind === "logo" ? "logoStorageKey" : "coverImageStorageKey";
  const previousKey = org[keyField];
  org[urlField] = "";
  org[keyField] = "";
  org.updatedBy = user._id;
  await org.save();
  if (previousKey) await cloudinary.uploader.destroy(previousKey, { resource_type: "image" }).catch((error) => console.error("Company asset cleanup failed:", error.message));
  return { [urlField]: "" };
};

export const listLocations = async (organizationId, query) => {
  const page = Math.max(1, Number(query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 20));
  const filter = locationBase(organizationId);
  if (query.status && query.status !== "all") filter.status = query.status;
  for (const key of ["city", "state", "country"]) if (query[key]) filter[key] = { $regex: String(query[key]).trim(), $options: "i" };
  if (query.search) filter.$or = ["name", "code", "city", "state", "country", "addressLine1"].map((field) => ({ [field]: { $regex: String(query.search).trim(), $options: "i" } }));
  const sort = ["name", "city", "createdAt", "updatedAt"].includes(query.sort) ? query.sort : "name";
  const [rows, total] = await Promise.all([
    Location.find(filter).sort({ [sort]: query.order === "desc" ? -1 : 1 }).skip((page - 1) * limit).limit(limit).lean(),
    Location.countDocuments(filter),
  ]);
  return { data: rows.map(locationJson), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
};
export const getLocation = async (organizationId, id) => {
  const location = await Location.findOne({ ...locationBase(organizationId), _id: id }).lean();
  if (!location) throw new ApiError(404, "Office location not found.");
  return locationJson(location);
};
const saveHeadOffice = async (organizationId, locationId, userId) => {
  const session = await mongoose.startSession();
  try {
    try {
      await session.withTransaction(async () => {
        await Location.updateMany({ ...locationBase(organizationId), _id: { $ne: locationId } }, { isHeadOffice: false, updatedBy: userId }, { session });
        const selected = await Location.findOneAndUpdate(
          { ...locationBase(organizationId), _id: locationId, status: "active" },
          { isHeadOffice: true, updatedBy: userId },
          { new: true, session },
        );
        if (!selected) throw new ApiError(404, "Active office location not found.");
        await Organization.updateOne({ _id: organizationId }, { headOfficeLocationId: locationId, updatedBy: userId }, { session });
      });
    } catch (error) {
      if (!/transaction numbers|replica set|mongos/i.test(error.message)) throw error;
      const selected = await Location.exists({ ...locationBase(organizationId), _id: locationId, status: "active" });
      if (!selected) throw new ApiError(404, "Active office location not found.");
      await Location.bulkWrite([
        { updateMany: { filter: { ...locationBase(organizationId), _id: { $ne: locationId } }, update: { $set: { isHeadOffice: false, updatedBy: userId } } } },
        { updateOne: { filter: { ...locationBase(organizationId), _id: locationId }, update: { $set: { isHeadOffice: true, updatedBy: userId } } } },
      ]);
      await Organization.updateOne({ _id: organizationId }, { headOfficeLocationId: locationId, updatedBy: userId });
    }
  } finally {
    await session.endSession();
  }
};
export const createLocation = async (organizationId, user, payload) => {
  let location;
  try {
    location = await Location.create({ ...payload, code: payload.code.toUpperCase(), organizationId, createdBy: user._id });
  } catch (error) {
    if (error?.code === 11000) throw new ApiError(409, "Location code already exists.");
    throw error;
  }
  try {
    const existingHeadOffice = await Location.exists({ ...locationBase(organizationId), isHeadOffice: true, _id: { $ne: location._id } });
    if (payload.isHeadOffice || !existingHeadOffice) await saveHeadOffice(organizationId, location._id, user._id);
  } catch (error) {
    await Location.deleteOne({ _id: location._id });
    throw error;
  }
  return getLocation(organizationId, location._id);
};
export const updateLocation = async (organizationId, user, id, payload) => {
  const location = await Location.findOne({ ...locationBase(organizationId), _id: id });
  if (!location) throw new ApiError(404, "Office location not found.");
  const wantsHeadOffice = payload.isHeadOffice === true;
  if (payload.isHeadOffice === false && location.isHeadOffice) throw new ApiError(409, "Select another head office before removing this one.");
  if (payload.status === "inactive" && location.isHeadOffice) throw new ApiError(409, "The active head office cannot be deactivated.");
  Object.assign(location, payload, payload.code ? { code: payload.code.toUpperCase() } : {}, { updatedBy: user._id });
  try { await location.save(); } catch (error) { if (error?.code === 11000) throw new ApiError(409, "Location code already exists."); throw error; }
  if (wantsHeadOffice) await saveHeadOffice(organizationId, location._id, user._id);
  return getLocation(organizationId, id);
};
export const setHeadOffice = async (organizationId, user, id) => {
  await saveHeadOffice(organizationId, id, user._id);
  return getLocation(organizationId, id);
};
export const deleteLocation = async (organizationId, user, id) => {
  const location = await Location.findOne({ ...locationBase(organizationId), _id: id });
  if (!location) throw new ApiError(404, "Office location not found.");
  if (location.isHeadOffice) throw new ApiError(409, "Select another head office before deleting this location.");
  const [employees, holidays, tickets] = await Promise.all([
    Employee.countDocuments({ organizationId, workLocationId: id, status: "active" }),
    Holiday.countDocuments({ organizationId, locationIds: id, deletedAt: null }),
    SupportTicket.countDocuments({ organizationId, locationId: id, deletedAt: null }),
  ]);
  const references = employees + holidays + tickets;
  if (references) throw new ApiError(409, `Location is referenced by ${references} active record(s). Deactivate it instead.`);
  location.deletedAt = new Date(); location.deletedBy = user._id; location.status = "inactive"; location.updatedBy = user._id;
  await location.save();
  return { id: String(location._id) };
};
