import multer from "multer";
import path from "node:path";
import { ApiError } from "../utils/ApiError.js";

export const LOGO_MAX_BYTES = 5 * 1024 * 1024;
export const COVER_MAX_BYTES = 10 * 1024 * 1024;
export const LOGO_TYPES = ["image/png", "image/jpeg"];
export const COVER_TYPES = ["image/png", "image/jpeg", "image/webp"];
const extensions = {
  logo: new Set([".png", ".jpg", ".jpeg"]),
  cover: new Set([".png", ".jpg", ".jpeg", ".webp"]),
};
const types = { logo: LOGO_TYPES, cover: COVER_TYPES };
const limits = { logo: LOGO_MAX_BYTES, cover: COVER_MAX_BYTES };

export const companyAssetUpload = (kind) => multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fileSize: limits[kind] },
  fileFilter: (req, file, callback) => {
    const valid = types[kind].includes(file.mimetype) && extensions[kind].has(path.extname(file.originalname).toLowerCase());
    callback(valid ? null : new ApiError(400, `Unsupported ${kind} image type.`), valid);
  },
}).single("file");
