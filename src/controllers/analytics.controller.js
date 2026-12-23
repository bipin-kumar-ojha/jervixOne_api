import PageVisit from "../models/pageVisit.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";
import {
  clearBurstTrackerForTest,
  getExcludedIps,
  isInternalTrafficIgnored,
  isLikelyBot,
} from "../utils/botDetection.js";

export { clearBurstTrackerForTest, isLikelyBot };

const TIMEZONE_COUNTRY_HINTS = {
  "Asia/Kolkata": "India",
  "Asia/Calcutta": "India",
};

const LOCALHOST_HOSTS = ["localhost", "127.0.0.1", "::1", "[::1]"];
const LOCALHOST_IPS = ["127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"];
const GEO_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const GEO_CACHE_MAX_ENTRIES = 2000;
const GEO_TIMEOUT_MS = 1500;
const geoCache = new Map();

const trimString = (value) => (typeof value === "string" ? value.trim() : "");

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const decodeHeaderValue = (value) => {
  const raw = trimString(value);
  if (!raw) return "";
  try {
    return decodeURIComponent(raw).trim();
  } catch {
    return raw;
  }
};

const toFiniteNumber = (value, min = -Infinity, max = Infinity) => {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
};

const toPositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
};

export const normalizeIpAddress = (rawIp = "") => {
  let ip = trimString(rawIp);
  if (!ip) return "";
  if (ip.startsWith("[") && ip.includes("]")) {
    ip = ip.slice(1, ip.indexOf("]"));
  }
  ip = ip.replace(/^::ffff:/i, "");
  return ip;
};

export const extractClientIp = (req) => {
  const headers = req.headers || {};
  const cfConnectingIp = normalizeIpAddress(headers["cf-connecting-ip"]);
  if (cfConnectingIp) return cfConnectingIp;

  const xRealIp = normalizeIpAddress(headers["x-real-ip"]);
  if (xRealIp) return xRealIp;

  const forwarded = headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    const first = normalizeIpAddress(forwarded.split(",")[0]);
    if (first) return first;
  }

  return normalizeIpAddress(req.ip || req.socket?.remoteAddress || "");
};

const extractHostnameFromValue = (value) => {
  const raw = trimString(value);
  if (!raw) return "";
  try {
    const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw)
      ? raw
      : `http://${raw === "::1" ? "[::1]" : raw}`;
    return new URL(withScheme).hostname.toLowerCase();
  } catch {
    if (raw.startsWith("[")) {
      const end = raw.indexOf("]");
      if (end > 0) return raw.slice(0, end + 1).toLowerCase();
    }
    if (raw === "::1") return "::1";
    return raw.replace(/^https?:\/\//i, "").split(/[/:?#]/)[0].toLowerCase();
  }
};

const isLoopbackHostname = (hostname = "") => {
  const normalized = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!normalized) return false;
  return (
    normalized === "localhost"
    || normalized === "127.0.0.1"
    || normalized === "::1"
    || normalized.endsWith(".local")
    || normalized.endsWith(".localhost")
  );
};

export const isLoopbackOrPrivateIp = (ip = "") => {
  const normalized = normalizeIpAddress(ip).toLowerCase();
  if (!normalized) return true;
  if (normalized === "127.0.0.1" || normalized === "::1" || normalized === "localhost") return true;
  if (normalized.startsWith("127.")) return true;
  if (normalized.startsWith("10.") || normalized.startsWith("192.168.")) return true;
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(normalized)) return true;
  if (normalized.startsWith("fc") || normalized.startsWith("fd") || normalized.startsWith("fe80:")) {
    return true;
  }
  return false;
};

export const isLocalhostVisitRequest = (req, extractedIp = "") => {
  const candidates = [req.body?.host, req.headers?.origin, req.headers?.referer];
  if (candidates.some((candidate) => isLoopbackHostname(extractHostnameFromValue(candidate)))) {
    return true;
  }

  const normalizedIp = normalizeIpAddress(extractedIp).toLowerCase();
  return (
    normalizedIp === "127.0.0.1"
    || normalizedIp === "::1"
    || normalizedIp === "localhost"
    || normalizedIp.startsWith("127.")
  );
};

export const extractVisitHost = (req) => {
  const rawHost = trimString(req.body?.host);
  if (rawHost) {
    return extractHostnameFromValue(rawHost);
  }
  const fromOrigin = extractHostnameFromValue(req.headers?.origin);
  if (fromOrigin) return fromOrigin;
  return extractHostnameFromValue(req.headers?.referer);
};

const readGeoCache = (ip) => {
  const cached = geoCache.get(ip);
  if (!cached) return undefined;
  if (cached.expiresAt <= Date.now()) {
    geoCache.delete(ip);
    return undefined;
  }
  return cached.value;
};

const writeGeoCache = (ip, value) => {
  if (geoCache.size >= GEO_CACHE_MAX_ENTRIES) {
    const oldestKey = geoCache.keys().next().value;
    if (oldestKey !== undefined) geoCache.delete(oldestKey);
  }
  geoCache.set(ip, { value, expiresAt: Date.now() + GEO_CACHE_TTL_MS });
};

export const clearGeoCacheForTest = () => {
  geoCache.clear();
};

export const lookupIpGeolocation = async (ip) => {
  const normalizedIp = normalizeIpAddress(ip);
  if (!normalizedIp || isLoopbackOrPrivateIp(normalizedIp)) {
    return null;
  }

  const cached = readGeoCache(normalizedIp);
  if (cached !== undefined) {
    return cached;
  }

  let resolved = null;

  try {
    const res = await fetch(`https://ipapi.co/${encodeURIComponent(normalizedIp)}/json/`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
    });
    if (res.ok) {
      const data = await res.json();
      if (data && !data.error) {
        const city = trimString(data.city);
        const region = trimString(data.region);
        const country = trimString(data.country_name || data.country);
        const postalCode = trimString(data.postal);
        const isp = trimString(data.org || data.isp);
        const latitude = toFiniteNumber(data.latitude, -90, 90);
        const longitude = toFiniteNumber(data.longitude, -180, 180);
        if (city || region || country || postalCode || isp) {
          resolved = { city, region, country, postalCode, isp, latitude, longitude };
        }
      }
    }
  } catch {
    // Silent fallback to secondary IP geolocation provider
  }

  if (!resolved) {
    try {
      const res = await fetch(
        `http://ip-api.com/json/${encodeURIComponent(normalizedIp)}?fields=status,country,regionName,city,zip,lat,lon,isp,org`,
        {
          headers: { accept: "application/json" },
          signal: AbortSignal.timeout(GEO_TIMEOUT_MS),
        },
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.status === "success") {
          resolved = {
            city: trimString(data.city),
            region: trimString(data.regionName),
            country: trimString(data.country),
            postalCode: trimString(data.zip),
            isp: trimString(data.isp || data.org),
            latitude: toFiniteNumber(data.lat, -90, 90),
            longitude: toFiniteNumber(data.lon, -180, 180),
          };
        }
      }
    } catch {
      // Silent failure — analytics must stay fast and resilient
    }
  }

  writeGeoCache(normalizedIp, resolved);
  return resolved;
};

export const extractVisitLocation = (req, bodyTimezone = "") => {
  const headers = req.headers || {};
  let city = decodeHeaderValue(headers["x-vercel-ip-city"] || headers["cf-ipcity"]);
  let region = decodeHeaderValue(
    headers["x-vercel-ip-country-region"]
      || headers["x-vercel-ip-region"]
      || headers["cf-region"]
      || headers["cf-region-code"],
  );
  let country = decodeHeaderValue(headers["x-vercel-ip-country"] || headers["cf-ipcountry"]).toUpperCase();
  const postalCode = decodeHeaderValue(headers["cf-postal-code"] || headers["x-vercel-ip-postal-code"]);

  if (country === "XX" || country === "T1") {
    country = "";
  }

  const timezone = trimString(bodyTimezone) || decodeHeaderValue(headers["x-vercel-ip-timezone"]);

  if (!city && !region && !country && timezone) {
    const parts = timezone.split("/").map((part) => part.replace(/_/g, " ").trim()).filter(Boolean);
    if (parts.length >= 2) {
      region = parts[0];
      city = parts[parts.length - 1];
    } else if (parts.length === 1) {
      city = parts[0];
    }
    country = TIMEZONE_COUNTRY_HINTS[timezone] || "";
  }

  const label = [city, region, country].filter(Boolean).join(", ") || "Unknown";

  return {
    city,
    region,
    country,
    postalCode,
    label,
    timezone,
  };
};

const resolveVisitGeolocation = async (req, ipAddress) => {
  const headers = req.headers || {};
  const proxyCity = decodeHeaderValue(headers["x-vercel-ip-city"] || headers["cf-ipcity"]);
  const proxyRegion = decodeHeaderValue(
    headers["x-vercel-ip-country-region"]
      || headers["x-vercel-ip-region"]
      || headers["cf-region"]
      || headers["cf-region-code"],
  );
  let proxyCountry = decodeHeaderValue(headers["x-vercel-ip-country"] || headers["cf-ipcountry"]);
  if (proxyCountry.toUpperCase() === "XX" || proxyCountry.toUpperCase() === "T1") {
    proxyCountry = "";
  }
  const proxyPostalCode = decodeHeaderValue(
    headers["cf-postal-code"] || headers["x-vercel-ip-postal-code"],
  );
  const proxyLat = toFiniteNumber(
    headers["x-vercel-ip-latitude"] ?? headers["cf-iplatitude"],
    -90,
    90,
  );
  const proxyLon = toFiniteNumber(
    headers["x-vercel-ip-longitude"] ?? headers["cf-iplongitude"],
    -180,
    180,
  );

  const clientLat = toFiniteNumber(req.body?.latitude, -90, 90);
  const clientLon = toFiniteNumber(req.body?.longitude, -180, 180);
  const timezone = trimString(req.body?.timezone) || decodeHeaderValue(headers["x-vercel-ip-timezone"]);

  const ipGeo = await lookupIpGeolocation(ipAddress);

  let city = proxyCity || ipGeo?.city || "";
  let region = proxyRegion || ipGeo?.region || "";
  let country = ipGeo?.country || proxyCountry || "";
  const postalCode = proxyPostalCode || ipGeo?.postalCode || "";
  const isp = ipGeo?.isp || "";
  const latitude = clientLat !== null ? clientLat : (ipGeo?.latitude ?? proxyLat ?? null);
  const longitude = clientLon !== null ? clientLon : (ipGeo?.longitude ?? proxyLon ?? null);

  let locationSource = "";
  if (clientLat !== null && clientLon !== null) {
    locationSource = "Browser Geolocation";
  } else if (ipGeo || proxyCity || proxyRegion || proxyCountry) {
    locationSource = "IP Geolocation";
  } else {
    locationSource = "Browser Timezone";
  }

  if (!city && !region && !country && timezone) {
    const parts = timezone.split("/").map((part) => part.replace(/_/g, " ").trim()).filter(Boolean);
    if (parts.length >= 2) {
      region = parts[0];
      city = parts[parts.length - 1];
    } else if (parts.length === 1) {
      city = parts[0];
    }
    country = TIMEZONE_COUNTRY_HINTS[timezone] || "";
  }

  const label = [city, region, country].filter(Boolean).join(", ") || "Unknown";

  return {
    city,
    region,
    country,
    postalCode,
    isp,
    latitude,
    longitude,
    locationSource,
    label,
    timezone,
  };
};

const deriveSystemName = ({ os, osVersion, deviceModel, architecture, deviceType }) => {
  const archLower = trimString(architecture).toLowerCase();
  const formattedArch = archLower === "arm64" || archLower === "arm"
    ? (os === "macOS" ? "Apple Silicon / ARM64" : "ARM64")
    : archLower === "x64" || archLower === "x86_64" || archLower === "amd64"
      ? "x64"
      : trimString(architecture);

  if (os === "macOS") {
    const meta = [osVersion ? `macOS ${osVersion}` : "macOS", formattedArch].filter(Boolean).join(" · ");
    return `Apple Mac (${meta})`;
  }

  if (os === "Windows") {
    const base = osVersion ? `Windows ${osVersion} PC` : "Windows PC";
    return formattedArch ? `${base} · ${formattedArch}` : base;
  }

  if (deviceModel) {
    const osMeta = [os, osVersion].filter((v) => v && v !== "Unknown").join(" ");
    return osMeta ? `${deviceModel} (${osMeta})` : deviceModel;
  }

  const parts = [
    [os, osVersion].filter((v) => v && v !== "Unknown").join(" "),
    formattedArch,
    deviceType !== "Unknown" ? deviceType : "",
  ].filter(Boolean);

  return parts.join(" · ") || "Unknown";
};

export const parseUserAgentInfo = (req) => {
  const body = req.body || {};
  const userAgent = trimString(body.userAgent) || trimString(req.headers?.["user-agent"]);

  let browser = trimString(body.browser);
  if (!browser && userAgent) {
    if (/Edg\//i.test(userAgent)) browser = "Edge";
    else if (/OPR\/|Opera/i.test(userAgent)) browser = "Opera";
    else if (/SamsungBrowser/i.test(userAgent)) browser = "Samsung Internet";
    else if (/Chrome\/|CriOS\//i.test(userAgent) && !/Chromium/i.test(userAgent)) browser = "Chrome";
    else if (/Firefox\/|FxiOS\//i.test(userAgent)) browser = "Firefox";
    else if (/Safari\//i.test(userAgent)) browser = "Safari";
    else browser = "Other";
  }

  let os = trimString(body.os);
  if (!os && userAgent) {
    if (/iPhone|iPad|iPod/i.test(userAgent)) os = "iOS";
    else if (/Android/i.test(userAgent)) os = "Android";
    else if (/Windows/i.test(userAgent)) os = "Windows";
    else if (/Mac OS X|Macintosh/i.test(userAgent)) os = "macOS";
    else if (/CrOS/i.test(userAgent)) os = "ChromeOS";
    else if (/Linux/i.test(userAgent)) os = "Linux";
    else os = "Other";
  }

  let osVersion = trimString(body.osVersion);
  if (!osVersion && userAgent) {
    const winMatch = userAgent.match(/Windows NT (\d+\.\d+)/i);
    const macMatch = userAgent.match(/Mac OS X (\d+[._]\d+(?:[._]\d+)?)/i);
    const iosMatch = userAgent.match(/OS (\d+[._]\d+(?:[._]\d+)?) like Mac OS X/i);
    const androidMatch = userAgent.match(/Android (\d+(?:\.\d+)?)/i);
    if (winMatch) {
      osVersion = winMatch[1] === "10.0" ? "10/11" : winMatch[1];
    } else if (iosMatch) {
      osVersion = iosMatch[1].replace(/_/g, ".");
    } else if (macMatch) {
      osVersion = macMatch[1].replace(/_/g, ".");
    } else if (androidMatch) {
      osVersion = androidMatch[1];
    }
  }

  let deviceModel = trimString(body.deviceModel);
  if (!deviceModel && userAgent) {
    if (/iPhone/i.test(userAgent)) deviceModel = "iPhone";
    else if (/iPad/i.test(userAgent)) deviceModel = "iPad";
    else {
      const androidModel = userAgent.match(/Android [^;)]*;\s*([^;)]+?)\s*(?:Build\/|\))/i);
      if (androidModel?.[1] && !/^K$/i.test(androidModel[1].trim())) {
        deviceModel = androidModel[1].trim();
      }
    }
  }

  let deviceType = trimString(body.deviceType);
  if (!deviceType && userAgent) {
    if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(userAgent)) deviceType = "Tablet";
    else if (/Mobi|iPhone|iPod|Android.*Mobile|BlackBerry|IEMobile/i.test(userAgent)) deviceType = "Mobile";
    else deviceType = "Desktop";
  }

  let architecture = trimString(body.architecture);
  if (!architecture && userAgent) {
    if (/arm64|aarch64/i.test(userAgent)) architecture = "ARM64";
    else if (/x86_64|win64|wow64|amd64|x64/i.test(userAgent)) architecture = "x64";
  }

  const cpuCores = toFiniteNumber(body.cpuCores, 1, 512);
  const memoryGb = toFiniteNumber(body.memoryGb, 0.1, 4096);

  const normalizedOs = os || "Unknown";
  const normalizedDeviceType = deviceType || "Unknown";

  const browserLabel =
    trimString(body.browserLabel)
    || [browser, os, deviceType].filter(Boolean).join(" • ")
    || "Unknown";

  const systemName =
    trimString(body.systemName)
    || deriveSystemName({
      os: normalizedOs,
      osVersion,
      deviceModel,
      architecture,
      deviceType: normalizedDeviceType,
    });

  return {
    browser: browser || "Unknown",
    os: normalizedOs,
    osVersion,
    deviceModel,
    deviceType: normalizedDeviceType,
    architecture,
    cpuCores,
    memoryGb,
    systemName,
    browserLabel,
    userAgent,
  };
};

const getExcludedIpList = () => [...LOCALHOST_IPS, ...getExcludedIps()];

const getBaseTrafficFilter = () => {
  const excludedIps = getExcludedIpList();
  return {
    host: { $nin: LOCALHOST_HOSTS },
    ipAddress: { $nin: excludedIps },
    ip: { $nin: excludedIps },
  };
};

const resolveBotTypeFilter = (query = {}) => {
  const type = trimString(query.type).toLowerCase();
  const includeBots = trimString(String(query.includeBots ?? "")).toLowerCase() === "true";

  if (type) {
    if (type === "humans") return { isBot: { $ne: true } };
    if (type === "bots") return { isBot: true };
    if (type === "all") return {};
    throw new ApiError(400, "type must be 'all', 'humans', or 'bots'");
  }

  if (includeBots) {
    return {};
  }

  // Filter out automated bots/crawlers by default so real visitor metrics stay accurate.
  return { isBot: { $ne: true } };
};

const getVisitCounts = async (path = "", query = {}) => {
  const normalizedPath = trimString(path);
  const baseFilter = {
    ...getBaseTrafficFilter(),
    ...resolveBotTypeFilter(query),
  };
  const pathMatch = normalizedPath
    ? { ...baseFilter, path: normalizedPath }
    : { ...baseFilter };

  const [pageVisits, pageUniqueIds, pageRepeatVisits, siteTotalVisits, siteRepeatVisits] =
    await Promise.all([
      PageVisit.countDocuments(pathMatch),
      PageVisit.distinct("visitorId", pathMatch),
      PageVisit.countDocuments(
        normalizedPath
          ? { ...baseFilter, path: normalizedPath, isPageRepeat: true }
          : { ...baseFilter, isRepeat: true },
      ),
      PageVisit.countDocuments(baseFilter),
      PageVisit.countDocuments({ ...baseFilter, isRepeat: true }),
    ]);

  return {
    pageVisits,
    pageUniqueVisitors: pageUniqueIds.length,
    pageRepeatVisits,
    siteTotalVisits,
    siteRepeatVisits,
  };
};

export const buildDashboardMatch = (query = {}) => {
  const match = {
    ...getBaseTrafficFilter(),
    ...resolveBotTypeFilter(query),
  };
  const path = trimString(query.path);
  const search = trimString(query.search);
  const rawDays = query.days;

  if (rawDays !== undefined) {
    const normalizedDays = trimString(String(rawDays)).toLowerCase();
    if (normalizedDays && normalizedDays !== "all") {
      const days = Number.parseInt(normalizedDays, 10);
      if (!Number.isFinite(days) || days < 1) {
        throw new ApiError(400, "days must be a positive integer or 'all'");
      }
      match.visitedAt = { $gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) };
    }
  }

  if (path) {
    match.path = path;
  }

  if (search) {
    const regex = new RegExp(escapeRegex(search), "i");
    match.$or = [
      { path: regex },
      { pageTitle: regex },
      { host: regex },
      { ipAddress: regex },
      { ip: regex },
      { isp: regex },
      { locationLabel: regex },
      { city: regex },
      { region: regex },
      { country: regex },
      { systemName: regex },
      { browser: regex },
      { browserLabel: regex },
      { os: regex },
      { deviceModel: regex },
      { deviceType: regex },
      { botReason: regex },
      { visitorId: regex },
      { referrer: regex },
    ];
  }

  return match;
};

const nonEmptyExpr = (field, fallback = "Unknown") => ({
  $cond: [
    { $or: [{ $eq: [field, ""] }, { $eq: [field, null] }] },
    fallback,
    field,
  ],
});

export const recordPageVisit = asyncHandler(async (req, res) => {
  const ipAddress = extractClientIp(req);

  if (isLocalhostVisitRequest(req, ipAddress)) {
    return res.status(200).json({
      success: true,
      ignored: "localhost",
    });
  }

  if (isInternalTrafficIgnored(req, ipAddress)) {
    return res.status(200).json({
      success: true,
      ignored: "excluded",
    });
  }

  const path = trimString(req.body.path);
  const visitorId = trimString(req.body.visitorId);

  if (!path || !visitorId) {
    throw new ApiError(400, "path and visitorId are required");
  }

  const host = extractVisitHost(req);
  const pageTitle = trimString(req.body.pageTitle);
  const sessionId = trimString(req.body.sessionId);
  const language = trimString(req.body.language);
  const referrer = trimString(req.body.referrer);
  const screen = trimString(req.body.screen);

  const location = await resolveVisitGeolocation(req, ipAddress);
  const { isBot, botReason } = isLikelyBot(req, { ...location, ipAddress });

  const repeatScopeFilter = {
    ...getBaseTrafficFilter(),
    isBot: isBot ? true : { $ne: true },
  };

  const [priorSiteCount, priorPageCount] = await Promise.all([
    PageVisit.countDocuments({ ...repeatScopeFilter, visitorId }),
    PageVisit.countDocuments({ ...repeatScopeFilter, visitorId, path }),
  ]);

  const ua = parseUserAgentInfo(req);

  const isRepeat = Boolean(
    priorSiteCount > 0 || req.body.isRepeat === true || req.body.isRepeat === "true",
  );
  const isPageRepeat = Boolean(
    priorPageCount > 0 || req.body.isPageRepeat === true || req.body.isPageRepeat === "true",
  );
  const visitNumber = Math.max(priorSiteCount + 1, toPositiveInt(req.body.visitNumber, 1));
  const pageVisitNumber = Math.max(priorPageCount + 1, toPositiveInt(req.body.pageVisitNumber, 1));

  await PageVisit.create({
    path,
    pageTitle,
    host,
    visitorId,
    sessionId,
    isRepeat,
    isPageRepeat,
    visitNumber,
    pageVisitNumber,
    browser: ua.browser,
    os: ua.os,
    osVersion: ua.osVersion,
    deviceModel: ua.deviceModel,
    deviceType: ua.deviceType,
    architecture: ua.architecture,
    cpuCores: ua.cpuCores,
    memoryGb: ua.memoryGb,
    systemName: ua.systemName,
    browserLabel: ua.browserLabel,
    userAgent: ua.userAgent,
    ipAddress,
    ip: ipAddress,
    isp: location.isp,
    city: location.city,
    region: location.region,
    country: location.country,
    postalCode: location.postalCode,
    latitude: location.latitude,
    longitude: location.longitude,
    locationSource: location.locationSource,
    locationLabel: location.label,
    timezone: location.timezone,
    language,
    referrer,
    screen,
    visitedAt: new Date(),
    isBot,
    botReason,
  });

  const counts = await getVisitCounts(path);

  res.status(200).json({
    success: true,
    data: {
      path,
      ...counts,
      isBot,
      botReason,
      visitNumber,
      pageVisitNumber,
      ipAddress,
      systemName: ua.systemName,
      browser: {
        browser: ua.browser,
        os: ua.os,
        deviceType: ua.deviceType,
        label: ua.browserLabel,
      },
      location: {
        city: location.city,
        region: location.region,
        country: location.country,
        postalCode: location.postalCode,
        isp: location.isp,
        latitude: location.latitude,
        longitude: location.longitude,
        source: location.locationSource,
        label: location.label,
      },
    },
  });
});

export const getVisitSummary = asyncHandler(async (req, res) => {
  const path = trimString(req.query.path);
  const counts = await getVisitCounts(path, req.query);

  res.status(200).json({
    success: true,
    data: {
      path: path || null,
      ...counts,
    },
  });
});

const buildLast14DaysTrend = (trendRows = []) => {
  const byDate = new Map(trendRows.map((row) => [row.date, row]));
  const result = [];
  const todayUtc = new Date();
  const istNow = new Date(todayUtc.getTime() + 5.5 * 60 * 60 * 1000);

  for (let offset = 13; offset >= 0; offset -= 1) {
    const d = new Date(istNow.getTime() - offset * 24 * 60 * 60 * 1000);
    const dateKey = d.toISOString().slice(0, 10);
    const row = byDate.get(dateKey);
    result.push({
      date: dateKey,
      totalVisits: row?.totalVisits || 0,
      uniqueVisitors: row?.uniqueVisitors || 0,
      repeatVisits: row?.repeatVisits || 0,
    });
  }

  return result;
};

export const getAnalyticsDashboard = asyncHandler(async (req, res) => {
  const match = buildDashboardMatch(req.query);
  const locationExpr = nonEmptyExpr("$locationLabel", "Unknown");
  const browserExpr = nonEmptyExpr("$browserLabel", "Unknown");
  const systemExpr = nonEmptyExpr("$systemName", "Unknown");

  const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const trendMatch = match.visitedAt?.$gte && match.visitedAt.$gte > fourteenDaysAgo
    ? match
    : { ...match, visitedAt: { $gte: fourteenDaysAgo } };

  const [
    summaryRows,
    trendRows,
    rawPages,
    rawLocations,
    rawSystems,
    rawBrowsers,
    pageLocationGroups,
    pageSystemGroups,
    pageBrowserGroups,
    locationBrowserGroups,
    locationSystemGroups,
    systemBrowserGroups,
    systemLocationGroups,
    browserLocationGroups,
    recentVisits,
  ] = await Promise.all([
    PageVisit.aggregate([
      { $match: match },
      {
        $group: {
          _id: null,
          totalVisits: { $sum: 1 },
          uniqueVisitorsSet: { $addToSet: "$visitorId" },
          repeatVisits: { $sum: { $cond: ["$isRepeat", 1, 0] } },
        },
      },
      {
        $project: {
          _id: 0,
          totalVisits: 1,
          uniqueVisitors: { $size: "$uniqueVisitorsSet" },
          repeatVisits: 1,
        },
      },
    ]),
    PageVisit.aggregate([
      { $match: trendMatch },
      {
        $group: {
          _id: {
            $dateToString: {
              format: "%Y-%m-%d",
              date: "$visitedAt",
              timezone: "+05:30",
            },
          },
          totalVisits: { $sum: 1 },
          uniqueVisitorsSet: { $addToSet: "$visitorId" },
          repeatVisits: { $sum: { $cond: ["$isRepeat", 1, 0] } },
        },
      },
      {
        $project: {
          _id: 0,
          date: "$_id",
          totalVisits: 1,
          uniqueVisitors: { $size: "$uniqueVisitorsSet" },
          repeatVisits: 1,
        },
      },
      { $sort: { date: 1 } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $sort: { visitedAt: -1 } },
      {
        $group: {
          _id: "$path",
          pageTitle: { $first: "$pageTitle" },
          totalVisits: { $sum: 1 },
          uniqueVisitorsSet: { $addToSet: "$visitorId" },
          repeatVisits: { $sum: { $cond: ["$isPageRepeat", 1, 0] } },
          lastVisitedAt: { $max: "$visitedAt" },
        },
      },
      {
        $project: {
          _id: 0,
          path: "$_id",
          pageTitle: 1,
          totalVisits: 1,
          uniqueVisitors: { $size: "$uniqueVisitorsSet" },
          repeatVisits: 1,
          lastVisitedAt: 1,
        },
      },
      { $sort: { totalVisits: -1, lastVisitedAt: -1 } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $sort: { visitedAt: -1 } },
      {
        $group: {
          _id: { locationLabel: locationExpr, path: "$path" },
          city: { $first: "$city" },
          region: { $first: "$region" },
          country: { $first: "$country" },
          postalCode: { $first: "$postalCode" },
          pathVisits: { $sum: 1 },
          visitors: { $addToSet: "$visitorId" },
          repeatVisits: { $sum: { $cond: ["$isRepeat", 1, 0] } },
          lastVisitedAt: { $max: "$visitedAt" },
        },
      },
      { $sort: { pathVisits: -1, lastVisitedAt: -1 } },
      {
        $group: {
          _id: "$_id.locationLabel",
          city: { $first: "$city" },
          region: { $first: "$region" },
          country: { $first: "$country" },
          postalCode: { $first: "$postalCode" },
          totalVisits: { $sum: "$pathVisits" },
          visitorSets: { $push: "$visitors" },
          repeatVisits: { $sum: "$repeatVisits" },
          topPath: { $first: "$_id.path" },
          lastVisitedAt: { $max: "$lastVisitedAt" },
        },
      },
      {
        $project: {
          _id: 0,
          locationLabel: "$_id",
          city: 1,
          region: 1,
          country: 1,
          postalCode: 1,
          totalVisits: 1,
          uniqueVisitors: {
            $size: {
              $reduce: {
                input: "$visitorSets",
                initialValue: [],
                in: { $setUnion: ["$$value", "$$this"] },
              },
            },
          },
          repeatVisits: 1,
          topPath: 1,
          lastVisitedAt: 1,
        },
      },
      { $sort: { totalVisits: -1, lastVisitedAt: -1 } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $sort: { visitedAt: -1 } },
      {
        $group: {
          _id: systemExpr,
          os: { $first: nonEmptyExpr("$os", "Unknown") },
          osVersion: { $first: "$osVersion" },
          deviceModel: { $first: "$deviceModel" },
          deviceType: { $first: nonEmptyExpr("$deviceType", "Unknown") },
          architecture: { $first: "$architecture" },
          totalVisits: { $sum: 1 },
          uniqueVisitorsSet: { $addToSet: "$visitorId" },
          repeatVisits: { $sum: { $cond: ["$isRepeat", 1, 0] } },
          lastVisitedAt: { $max: "$visitedAt" },
        },
      },
      {
        $project: {
          _id: 0,
          systemName: "$_id",
          os: 1,
          osVersion: 1,
          deviceModel: 1,
          deviceType: 1,
          architecture: 1,
          totalVisits: 1,
          uniqueVisitors: { $size: "$uniqueVisitorsSet" },
          repeatVisits: 1,
          lastVisitedAt: 1,
        },
      },
      { $sort: { totalVisits: -1, lastVisitedAt: -1 } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $sort: { visitedAt: -1 } },
      {
        $group: {
          _id: browserExpr,
          browser: { $first: nonEmptyExpr("$browser", "Unknown") },
          os: { $first: nonEmptyExpr("$os", "Unknown") },
          deviceType: { $first: nonEmptyExpr("$deviceType", "Unknown") },
          totalVisits: { $sum: 1 },
          uniqueVisitorsSet: { $addToSet: "$visitorId" },
          repeatVisits: { $sum: { $cond: ["$isRepeat", 1, 0] } },
          lastVisitedAt: { $max: "$visitedAt" },
        },
      },
      {
        $project: {
          _id: 0,
          browserLabel: "$_id",
          browser: 1,
          os: 1,
          deviceType: 1,
          totalVisits: 1,
          uniqueVisitors: { $size: "$uniqueVisitorsSet" },
          repeatVisits: 1,
          lastVisitedAt: 1,
        },
      },
      { $sort: { totalVisits: -1, lastVisitedAt: -1 } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { path: "$path", locationLabel: locationExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.path", items: { $push: { locationLabel: "$_id.locationLabel", count: "$count" } } } },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { path: "$path", systemName: systemExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.path", items: { $push: { systemName: "$_id.systemName", count: "$count" } } } },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { path: "$path", browserLabel: browserExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.path", items: { $push: { browserLabel: "$_id.browserLabel", count: "$count" } } } },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { locationLabel: locationExpr, browserLabel: browserExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.locationLabel", items: { $push: { browserLabel: "$_id.browserLabel", count: "$count" } } } },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { locationLabel: locationExpr, systemName: systemExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.locationLabel", items: { $push: { systemName: "$_id.systemName", count: "$count" } } } },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { systemName: systemExpr, browserLabel: browserExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.systemName", top: { $first: "$_id.browserLabel" } } },
      { $project: { _id: 0, key: "$_id", top: 1 } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { systemName: systemExpr, locationLabel: locationExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.systemName", top: { $first: "$_id.locationLabel" } } },
      { $project: { _id: 0, key: "$_id", top: 1 } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { browserLabel: browserExpr, locationLabel: locationExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $group: { _id: "$_id.browserLabel", top: { $first: "$_id.locationLabel" } } },
      { $project: { _id: 0, key: "$_id", top: 1 } },
    ]),
    PageVisit.find(match)
      .sort({ visitedAt: -1, createdAt: -1 })
      .limit(200)
      .lean(),
  ]);

  const toListMap = (rows = []) => new Map(rows.map((row) => [row.key, row.items || []]));
  const toTopMap = (rows = []) => new Map(rows.map((row) => [row.key, row.top || null]));

  const pageLocationsMap = toListMap(pageLocationGroups);
  const pageSystemsMap = toListMap(pageSystemGroups);
  const pageBrowsersMap = toListMap(pageBrowserGroups);
  const locationBrowsersMap = toListMap(locationBrowserGroups);
  const locationSystemsMap = toListMap(locationSystemGroups);
  const systemTopBrowserMap = toTopMap(systemBrowserGroups);
  const systemTopLocationMap = toTopMap(systemLocationGroups);
  const browserTopLocationMap = toTopMap(browserLocationGroups);

  const pages = rawPages.map((page) => ({
    ...page,
    topLocations: pageLocationsMap.get(page.path) || [],
    topSystems: pageSystemsMap.get(page.path) || [],
    topBrowsers: pageBrowsersMap.get(page.path) || [],
  }));

  const locations = rawLocations.map((loc) => ({
    ...loc,
    topBrowsers: locationBrowsersMap.get(loc.locationLabel) || [],
    topSystems: locationSystemsMap.get(loc.locationLabel) || [],
  }));

  const systems = rawSystems.map((sys) => ({
    ...sys,
    topBrowser: systemTopBrowserMap.get(sys.systemName) || null,
    topLocation: systemTopLocationMap.get(sys.systemName) || null,
  }));

  const browsers = rawBrowsers.map((b) => ({
    ...b,
    topLocation: browserTopLocationMap.get(b.browserLabel) || null,
  }));

  const totals = summaryRows[0] || {
    totalVisits: 0,
    uniqueVisitors: 0,
    repeatVisits: 0,
  };

  const repeatRate =
    totals.totalVisits > 0
      ? Number(((totals.repeatVisits / totals.totalVisits) * 100).toFixed(2))
      : 0;

  res.status(200).json({
    success: true,
    data: {
      summary: {
        totalVisits: totals.totalVisits,
        uniqueVisitors: totals.uniqueVisitors,
        repeatVisits: totals.repeatVisits,
        repeatRate,
        topPage: pages[0]?.path || null,
        topLocation: locations[0]?.locationLabel || null,
        topBrowser: browsers[0]?.browserLabel || null,
        topSystem: systems[0]?.systemName || null,
      },
      dailyTrend: buildLast14DaysTrend(trendRows),
      pages,
      locations,
      systems,
      browsers,
      recentVisits,
    },
  });
});
