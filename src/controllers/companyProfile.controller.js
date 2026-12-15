import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import { logAudit } from "../services/audit.service.js";
import { COMPANY_SIZES } from "../utils/companyProfile.util.js";
import { LOGO_MAX_BYTES, COVER_MAX_BYTES, LOGO_TYPES, COVER_TYPES } from "../middlewares/companyAssetUpload.middleware.js";
import * as service from "../services/companyProfile.service.js";

const org = (req) => {
  if (!req.user?.organizationId) throw new ApiError(400, "No organization linked to your account.");
  return req.user.organizationId;
};
const send = (res, data, message, status = 200, extra = {}) => res.status(status).json({ success: true, ...(message && { message }), data, ...extra });
const audit = (req, action, resourceId, changedFields = []) => logAudit({ userId: req.user._id, organizationId: org(req), action, resource: action.startsWith("location.") ? "Location" : "Organization", resourceId, metadata: { changedFields }, req });
const has = (req, key) => Boolean(req.user.role?.isSystem || String(req.user.role?.name).toLowerCase() === "super admin" || req.user.role?.permissions?.includes(key));

export const getProfile = asyncHandler(async (req,res)=>send(res,await service.getProfile(org(req),req.user),"Organization profile fetched successfully."));
export const updateProfile = asyncHandler(async (req,res)=>{const data=await service.updateProfile(org(req),req.user,req.body);await audit(req,"company_profile.updated",org(req),Object.keys(req.body));send(res,data,"Organization profile updated successfully.");});
export const updateLegal = asyncHandler(async (req,res)=>{const data=await service.updateLegal(org(req),req.user,req.body);await audit(req,"company_profile.legal_updated",org(req),Object.keys(req.body));send(res,data,"Company legal information updated successfully.");});
export const updateBranding = asyncHandler(async (req,res)=>{const data=await service.updateBranding(org(req),req.user,req.body);await audit(req,"company_profile.branding_updated",org(req),Object.keys(req.body));send(res,data,"Company branding updated successfully.");});
export const uploadLogo = asyncHandler(async (req,res)=>{const data=await service.replaceAsset(org(req),req.user,"logo",req.file);await audit(req,"company_profile.logo_updated",org(req),["logoUrl"]);send(res,data,"Company logo updated successfully.",201);});
export const deleteLogo = asyncHandler(async (req,res)=>{const data=await service.deleteAsset(org(req),req.user,"logo");await audit(req,"company_profile.logo_deleted",org(req),["logoUrl"]);send(res,data,"Company logo deleted successfully.");});
export const uploadCover = asyncHandler(async (req,res)=>{const data=await service.replaceAsset(org(req),req.user,"cover",req.file);await audit(req,"company_profile.cover_updated",org(req),["coverImageUrl"]);send(res,data,"Company cover image updated successfully.",201);});
export const deleteCover = asyncHandler(async (req,res)=>{const data=await service.deleteAsset(org(req),req.user,"cover");await audit(req,"company_profile.cover_deleted",org(req),["coverImageUrl"]);send(res,data,"Company cover image deleted successfully.");});
export const meta = asyncHandler(async (req,res)=>send(res,{
  industries:["Software & Technology","Financial Services","Healthcare","Education","Manufacturing","Retail & E-commerce","Professional Services","Media & Entertainment","Hospitality","Construction & Real Estate","Other"],
  companySizes:COMPANY_SIZES.map((value)=>({value,label:`${value.replace("-", "–")} employees`})),
  legalStructures:["Sole Proprietorship","Partnership","Limited Liability Partnership","Private Limited Company","Public Limited Company","Nonprofit"],
  countries:["India","United States","United Kingdom","Canada","Australia","Singapore","United Arab Emirates"],
  timezones:Intl.supportedValuesOf?.("timeZone") || ["UTC","Asia/Kolkata"],
  permissions:{canUpdate:has(req,"companyProfile.update"),canViewLegal:has(req,"companyProfile.view_legal"),canUpdateLegal:has(req,"companyProfile.update_legal"),canManageBranding:has(req,"companyProfile.manage_branding"),canViewLocations:has(req,"locations.view"),canCreateLocations:has(req,"locations.create"),canUpdateLocations:has(req,"locations.update"),canDeleteLocations:has(req,"locations.delete")},
  upload:{logoMaxBytes:LOGO_MAX_BYTES,coverMaxBytes:COVER_MAX_BYTES,logoAllowedTypes:LOGO_TYPES,coverAllowedTypes:COVER_TYPES},
}));
export const listLocations=asyncHandler(async(req,res)=>{const result=await service.listLocations(org(req),req.query);send(res,result.data,"Office locations fetched successfully.",200,{pagination:result.pagination});});
export const getLocation=asyncHandler(async(req,res)=>send(res,await service.getLocation(org(req),req.params.id),"Office location fetched successfully."));
export const createLocation=asyncHandler(async(req,res)=>{const data=await service.createLocation(org(req),req.user,req.body);await audit(req,"location.created",data.id,Object.keys(req.body));send(res,data,"Office location created successfully.",201);});
export const updateLocation=asyncHandler(async(req,res)=>{const data=await service.updateLocation(org(req),req.user,req.params.id,req.body);await audit(req,"location.updated",data.id,Object.keys(req.body));send(res,data,"Office location updated successfully.");});
export const updateLocationStatus=asyncHandler(async(req,res)=>{const data=await service.updateLocation(org(req),req.user,req.params.id,{status:req.body.status});await audit(req,"location.status_changed",data.id,["status"]);send(res,data,"Office location status updated successfully.");});
export const setHeadOffice=asyncHandler(async(req,res)=>{if(req.body.isHeadOffice!==true)throw new ApiError(400,"isHeadOffice must be true.");const data=await service.setHeadOffice(org(req),req.user,req.params.id);await audit(req,"location.head_office_changed",data.id,["isHeadOffice"]);send(res,data,"Head office updated successfully.");});
export const deleteLocation=asyncHandler(async(req,res)=>{const data=await service.deleteLocation(org(req),req.user,req.params.id);await audit(req,"location.deleted",data.id,["deletedAt"]);send(res,data,"Office location deleted successfully.");});
