import multer from "multer";
import { ApiError } from "../utils/ApiError.js";

export const attendanceCsvUpload = multer({
  storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, callback) => file.mimetype === "text/csv" || file.originalname.toLowerCase().endsWith(".csv") ? callback(null, true) : callback(new ApiError(415, "Only CSV files are allowed"), false),
});
