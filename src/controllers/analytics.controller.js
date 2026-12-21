import PageVisit from "../models/pageVisit.model.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { ApiError } from "../utils/ApiError.js";

const TIMEZONE_COUNTRY_HINTS = {
  "Asia/Kolkata": "IN",
  "Asia/Calcutta": "IN",
};

const LOCALHOST_HOSTS = ["localhost", "127.0.0.1", "::1"];
const LOCALHOST_PATTERN = /(localhost|127\.0\.0\.1|::1)/i;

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

const extractHostnameFromUrl = (value) => {
  const raw = trimString(value);
  if (!raw) return "";
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return raw.replace(/^https?:\/\//i, "").split(/[/:?#]/)[0].toLowerCase();
  }
};

export const isLocalhostVisitRequest = (req) => {
  const candidates = [
    req.body?.host,
    req.headers?.origin,
    req.headers?.referer,
  ];
  return candidates.some((candidate) => LOCALHOST_PATTERN.test(String(candidate || "")));
};

export const extractVisitHost = (req) => {
  const rawHost = trimString(req.body?.host);
  if (rawHost) {
    return extractHostnameFromUrl(rawHost);
  }
  const fromOrigin = extractHostnameFromUrl(req.headers?.origin);
  if (fromOrigin) return fromOrigin;
  return extractHostnameFromUrl(req.headers?.referer);
};

export const extractClientIp = (req) => {
  const forwarded = req.headers?.["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
  }
  return trimString(req.ip);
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
    label,
    timezone,
  };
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

  let deviceType = trimString(body.deviceType);
  if (!deviceType && userAgent) {
    if (/iPad|Tablet|PlayBook|Silk|(Android(?!.*Mobile))/i.test(userAgent)) deviceType = "Tablet";
    else if (/Mobi|iPhone|iPod|Android.*Mobile|BlackBerry|IEMobile/i.test(userAgent)) deviceType = "Mobile";
    else deviceType = "Desktop";
  }

  const browserLabel =
    trimString(body.browserLabel)
    || [browser, os, deviceType].filter(Boolean).join(" • ")
    || "Unknown";

  return {
    browser: browser || "Unknown",
    os: os || "Unknown",
    deviceType: deviceType || "Unknown",
    browserLabel,
    userAgent,
  };
};

const nonLocalhostFilter = { host: { $nin: LOCALHOST_HOSTS } };

const getVisitCounts = async (path = "") => {
  const normalizedPath = trimString(path);
  const pathMatch = normalizedPath
    ? { ...nonLocalhostFilter, path: normalizedPath }
    : { ...nonLocalhostFilter };

  const [pageVisits, pageUniqueIds, pageRepeatVisits, siteTotalVisits, siteRepeatVisits] =
    await Promise.all([
      PageVisit.countDocuments(pathMatch),
      PageVisit.distinct("visitorId", pathMatch),
      PageVisit.countDocuments(
        normalizedPath
          ? { ...nonLocalhostFilter, path: normalizedPath, isPageRepeat: true }
          : { ...nonLocalhostFilter, isRepeat: true },
      ),
      PageVisit.countDocuments(nonLocalhostFilter),
      PageVisit.countDocuments({ ...nonLocalhostFilter, isRepeat: true }),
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
    host: { $nin: LOCALHOST_HOSTS },
  };
  const path = trimString(query.path);
  const search = trimString(query.search);
  const rawDays = query.days;

  if (rawDays !== undefined && trimString(String(rawDays)) !== "") {
    const days = Number.parseInt(rawDays, 10);
    if (!Number.isFinite(days) || days < 1) {
      throw new ApiError(400, "days must be a positive integer");
    }
    match.visitedAt = { $gte: new Date(Date.now() - days * 24 * 60 * 60 * 1000) };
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
      { locationLabel: regex },
      { city: regex },
      { region: regex },
      { country: regex },
      { browserLabel: regex },
      { browser: regex },
      { os: regex },
      { deviceType: regex },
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

const toPositiveInt = (value, fallback) => {
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
};

export const recordPageVisit = asyncHandler(async (req, res) => {
  if (isLocalhostVisitRequest(req)) {
    return res.status(200).json({
      success: true,
      ignored: "localhost",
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
  const referrer = trimString(req.body.referrer);
  const screen = trimString(req.body.screen);

  const ip = extractClientIp(req);
  const location = extractVisitLocation(req, req.body.timezone);
  const ua = parseUserAgentInfo(req);

  const [priorSiteCount, priorPageCount] = await Promise.all([
    PageVisit.countDocuments({ ...nonLocalhostFilter, visitorId }),
    PageVisit.countDocuments({ ...nonLocalhostFilter, visitorId, path }),
  ]);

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
    deviceType: ua.deviceType,
    browserLabel: ua.browserLabel,
    userAgent: ua.userAgent,
    ip,
    city: location.city,
    region: location.region,
    country: location.country,
    locationLabel: location.label,
    timezone: location.timezone,
    referrer,
    screen,
    visitedAt: new Date(),
  });

  const counts = await getVisitCounts(path);

  res.status(201).json({
    success: true,
    data: {
      path,
      ...counts,
      visitNumber,
      pageVisitNumber,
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
        label: location.label,
      },
    },
  });
});

export const getVisitSummary = asyncHandler(async (req, res) => {
  const path = trimString(req.query.path);
  const counts = await getVisitCounts(path);

  res.status(200).json({
    success: true,
    data: {
      path: path || null,
      ...counts,
    },
  });
});

export const getAnalyticsDashboard = asyncHandler(async (req, res) => {
  const match = buildDashboardMatch(req.query);
  const locationExpr = nonEmptyExpr("$locationLabel", "Unknown");
  const browserExpr = nonEmptyExpr("$browserLabel", "Unknown");

  const [
    summaryRows,
    rawPages,
    rawLocations,
    browsers,
    pageBrowserGroups,
    pageLocationGroups,
    locationBrowserGroups,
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
      {
        $group: {
          _id: {
            locationLabel: locationExpr,
            path: "$path",
          },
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
      {
        $group: {
          _id: {
            browserLabel: browserExpr,
            path: "$path",
          },
          browser: { $first: nonEmptyExpr("$browser", "Unknown") },
          os: { $first: nonEmptyExpr("$os", "Unknown") },
          deviceType: { $first: nonEmptyExpr("$deviceType", "Unknown") },
          pathVisits: { $sum: 1 },
          visitors: { $addToSet: "$visitorId" },
          repeatVisits: { $sum: { $cond: ["$isRepeat", 1, 0] } },
          lastVisitedAt: { $max: "$visitedAt" },
        },
      },
      { $sort: { pathVisits: -1, lastVisitedAt: -1 } },
      {
        $group: {
          _id: "$_id.browserLabel",
          browser: { $first: "$browser" },
          os: { $first: "$os" },
          deviceType: { $first: "$deviceType" },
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
          browserLabel: "$_id",
          browser: 1,
          os: 1,
          deviceType: 1,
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
      { $group: { _id: { path: "$path", browserLabel: browserExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      {
        $group: {
          _id: "$_id.path",
          items: { $push: { browserLabel: "$_id.browserLabel", count: "$count" } },
        },
      },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { path: "$path", locationLabel: locationExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      {
        $group: {
          _id: "$_id.path",
          items: { $push: { locationLabel: "$_id.locationLabel", count: "$count" } },
        },
      },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.aggregate([
      { $match: match },
      { $group: { _id: { locationLabel: locationExpr, browserLabel: browserExpr }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      {
        $group: {
          _id: "$_id.locationLabel",
          items: { $push: { browserLabel: "$_id.browserLabel", count: "$count" } },
        },
      },
      { $project: { _id: 0, key: "$_id", items: { $slice: ["$items", 5] } } },
    ]),
    PageVisit.find(match)
      .sort({ visitedAt: -1, createdAt: -1 })
      .limit(100)
      .lean(),
  ]);

  const toLookupMap = (rows = []) => new Map(rows.map((row) => [row.key, row.items || []]));
  const pageBrowsersMap = toLookupMap(pageBrowserGroups);
  const pageLocationsMap = toLookupMap(pageLocationGroups);
  const locationBrowsersMap = toLookupMap(locationBrowserGroups);

  const pages = rawPages.map((page) => ({
    ...page,
    topBrowsers: pageBrowsersMap.get(page.path) || [],
    topLocations: pageLocationsMap.get(page.path) || [],
  }));

  const locations = rawLocations.map((loc) => ({
    ...loc,
    topBrowsers: locationBrowsersMap.get(loc.locationLabel) || [],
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
      },
      pages,
      locations,
      browsers,
      recentVisits,
    },
  });
});
