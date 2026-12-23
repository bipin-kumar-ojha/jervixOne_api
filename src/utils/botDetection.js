import {
  BOT_USER_AGENT_PATTERNS,
  BURST_DISTINCT_PATH_THRESHOLD,
  BURST_WINDOW_MS,
  CLOUD_CRAWLER_ISP_PATTERNS,
  HEADLESS_USER_AGENT_PATTERNS,
} from "../constants/botDetection.js";

const MAX_TRACKED_BURST_IPS = 5000;
const burstTracker = new Map();

const trimString = (value) => (typeof value === "string" ? value.trim() : "");

const normalizeIp = (rawIp = "") => {
  let ip = trimString(rawIp);
  if (!ip) return "";
  if (ip.startsWith("[") && ip.includes("]")) {
    ip = ip.slice(1, ip.indexOf("]"));
  }
  return ip.replace(/^::ffff:/i, "");
};

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Short alphabetic tokens like "meta" or "aws" use word boundaries so unrelated ISP names are not false-positives.
const matchesIspPattern = (haystack, pattern) => {
  if (/^[a-z0-9]+$/i.test(pattern) && pattern.length <= 4) {
    return new RegExp(`\\b${escapeRegex(pattern)}\\b`, "i").test(haystack);
  }
  return haystack.includes(pattern.toLowerCase());
};

export const isDirectReferrer = (referrer) => {
  const normalized = trimString(referrer).toLowerCase();
  return !normalized || normalized === "direct";
};

export const clearBurstTrackerForTest = () => {
  burstTracker.clear();
};

const recordAndCheckBurst = (ip, path, referrer, now = Date.now()) => {
  const normalizedIp = normalizeIp(ip);
  const normalizedPath = trimString(path);
  if (!normalizedIp || !normalizedPath || !isDirectReferrer(referrer)) {
    return false;
  }

  let pathTimestamps = burstTracker.get(normalizedIp);
  if (!pathTimestamps) {
    if (burstTracker.size >= MAX_TRACKED_BURST_IPS) {
      const oldestKey = burstTracker.keys().next().value;
      if (oldestKey !== undefined) burstTracker.delete(oldestKey);
    }
    pathTimestamps = new Map();
    burstTracker.set(normalizedIp, pathTimestamps);
  }

  // Evict expired path hits outside the 60-second sliding window.
  for (const [trackedPath, timestamp] of pathTimestamps.entries()) {
    if (now - timestamp > BURST_WINDOW_MS) {
      pathTimestamps.delete(trackedPath);
    }
  }

  pathTimestamps.set(normalizedPath, now);
  return pathTimestamps.size >= BURST_DISTINCT_PATH_THRESHOLD;
};

/**
 * Classifies whether an incoming visit looks automated (crawler, headless browser, cloud ASN, or burst scraper).
 * Returns { isBot, botReason } and never blocks the request so link previews and SEO crawlers continue working.
 */
export const isLikelyBot = (req = {}, geoData = {}) => {
  const userAgent = (
    trimString(req.body?.userAgent)
    || trimString(req.headers?.["user-agent"])
  ).toLowerCase();

  // 1. Headless browser signatures (checked before generic UA tokens for accurate botReason attribution).
  if (
    req.body?.webdriver === true
    || (userAgent && HEADLESS_USER_AGENT_PATTERNS.some((token) => userAgent.includes(token)))
  ) {
    return { isBot: true, botReason: "headless_signature" };
  }

  // 2. Known crawler, social link-preview, and HTTP script User-Agent tokens.
  if (userAgent && BOT_USER_AGENT_PATTERNS.some((token) => userAgent.includes(token))) {
    return { isBot: true, botReason: "ua_match" };
  }

  // 3. Cloud/datacenter ISP or organization networks resolved from IP geolocation.
  const ispText = [trimString(geoData?.isp), trimString(geoData?.org)]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (ispText && CLOUD_CRAWLER_ISP_PATTERNS.some((pattern) => matchesIspPattern(ispText, pattern))) {
    return { isBot: true, botReason: "cloud_isp" };
  }

  // 4. Rapid multi-path scraping from a single IP with a Direct referrer within 60 seconds.
  const ip = trimString(geoData?.ipAddress)
    || normalizeIp(req.headers?.["cf-connecting-ip"])
    || normalizeIp(req.headers?.["x-real-ip"])
    || normalizeIp(String(req.headers?.["x-forwarded-for"] || "").split(",")[0])
    || normalizeIp(req.ip || req.socket?.remoteAddress || "");

  if (recordAndCheckBurst(ip, req.body?.path, req.body?.referrer)) {
    return { isBot: true, botReason: "burst_rate" };
  }

  return { isBot: false, botReason: null };
};

export const getExcludedIps = () => {
  const raw = process.env.EXCLUDED_IPS || "";
  return raw
    .split(",")
    .map((entry) => normalizeIp(entry))
    .filter(Boolean);
};

export const isInternalTrafficIgnored = (req = {}, extractedIp = "") => {
  const normalizedIp = normalizeIp(extractedIp);
  if (normalizedIp && getExcludedIps().includes(normalizedIp)) {
    return true;
  }

  const ignoreHeader = trimString(
    req.headers?.["x-analytics-ignore"] || req.headers?.["x-exclude-analytics"],
  ).toLowerCase();
  if (ignoreHeader === "true" || ignoreHeader === "1") {
    return true;
  }

  const cookieHeader = String(req.headers?.cookie || "");
  if (/(?:^|;\s*)(?:jervix_ignore_analytics|ignore_analytics)=(?:true|1)(?:;|$)/i.test(cookieHeader)) {
    return true;
  }

  return req.body?.ignoreInternal === true;
};
