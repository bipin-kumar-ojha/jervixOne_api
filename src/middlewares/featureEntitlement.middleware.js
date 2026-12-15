import { ApiError } from "../utils/ApiError.js";
export const requireFeature = (featureCode) => (req, res, next) => req.subscription?.features?.includes(featureCode) ? next() : next(new ApiError(403, "This feature is not included in your current JervixOne subscription.", true, "FEATURE_NOT_INCLUDED"));
