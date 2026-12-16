const ALLOWED_MOBILE_CHARS_REGEX = /^\+?[\d\s()-]+$/;
const NORMALIZED_MOBILE_REGEX = /^\+?\d{7,15}$/;

export const normalizeMobileNumber = (value) => {
  if (typeof value !== "string") return "";
  const trimmed = value.trim();
  if (!trimmed) return "";
  return trimmed.replace(/[\s()-]/g, "");
};

export const isValidMobileNumber = (value) => {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed || !ALLOWED_MOBILE_CHARS_REGEX.test(trimmed)) {
    return false;
  }
  return NORMALIZED_MOBILE_REGEX.test(normalizeMobileNumber(trimmed));
};
