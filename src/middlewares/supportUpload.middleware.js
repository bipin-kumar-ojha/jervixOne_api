import multer from "multer";
import path from "node:path";
import { ApiError } from "../utils/ApiError.js";

export const SUPPORT_MAX_FILE_SIZE = Number(process.env.SUPPORT_MAX_FILE_SIZE || 10 * 1024 * 1024);
export const SUPPORT_MAX_FILES = Number(process.env.SUPPORT_MAX_FILES || 5);
export const SUPPORT_ALLOWED_MIME_TYPES = ["image/png", "image/jpeg", "application/pdf", "text/plain", "application/msword", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"];
const extensions = new Set([".png", ".jpg", ".jpeg", ".pdf", ".txt", ".doc", ".docx"]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: SUPPORT_MAX_FILE_SIZE, files: SUPPORT_MAX_FILES },
  fileFilter: (req, file, callback) => {
    const valid = SUPPORT_ALLOWED_MIME_TYPES.includes(file.mimetype) && extensions.has(path.extname(file.originalname).toLowerCase());
    callback(valid ? null : new ApiError(400, "Unsupported attachment type."), valid);
  },
});
export const supportUpload = upload.array("files", SUPPORT_MAX_FILES);
