import { ApiError } from "../../utils/ApiError.js";

export const requireInternalAdmin = (req, res, next) => {
  if (!req.internalAdmin) throw new ApiError(403, "Forbidden: internal admin access required");
  next();
};
