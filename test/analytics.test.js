import assert from "node:assert/strict";
import http from "node:http";
import { PassThrough } from "node:stream";
import test from "node:test";
import jwt from "jsonwebtoken";

process.env.NODE_ENV ||= "test";
process.env.PORT ||= "0";
process.env.MONGODB_URI ||= "mongodb://127.0.0.1:27017/jervix_test";
process.env.JWT_SECRET ||= "test-jwt-secret";
process.env.JWT_EXPIRES_IN ||= "15m";
process.env.JWT_REFRESH_SECRET ||= "test-refresh-secret";
process.env.JWT_REFRESH_EXPIRES_IN ||= "7d";
process.env.CLOUDINARY_CLOUD_NAME ||= "test-cloud";
process.env.CLOUDINARY_API_KEY ||= "test-key";
process.env.CLOUDINARY_API_SECRET ||= "test-secret";

const { default: app } = await import("../src/app.js");
const { env } = await import("../src/config/env.js");
const { User } = await import("../src/models/user.model.js");
const { default: PageVisit } = await import("../src/models/pageVisit.model.js");
const {
  buildDashboardMatch,
  clearBurstTrackerForTest,
  clearGeoCacheForTest,
  extractClientIp,
  isLikelyBot,
  lookupIpGeolocation,
  parseUserAgentInfo,
} = await import("../src/controllers/analytics.controller.js");

const signAccessToken = (userId, tv = 0) =>
  jwt.sign(
    { sub: userId, tv, type: "access" },
    env.jwtSecret,
    {
      expiresIn: "15m",
      issuer: "jervix-api",
      audience: "jervix-app",
      algorithm: "HS256",
    },
  );

const invokeApp = ({ method = "GET", url = "/", headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const reqSocket = new PassThrough();
    reqSocket.remoteAddress = "127.0.0.1";
    const resSocket = new PassThrough();

    const payload = body !== undefined ? JSON.stringify(body) : "";
    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;
    req.headers = {
      ...Object.fromEntries(
        Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
      ),
      ...(payload
        ? {
            "content-type": "application/json",
            "content-length": String(Buffer.byteLength(payload)),
          }
        : {}),
    };

    const res = new http.ServerResponse(req);
    const chunks = [];
    resSocket.on("data", (chunk) => chunks.push(chunk));
    res.assignSocket(resSocket);

    res.on("finish", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const headerSplit = raw.indexOf("\r\n\r\n");
      const bodyText = headerSplit >= 0 ? raw.slice(headerSplit + 4) : raw;
      let json = null;
      try {
        json = bodyText ? JSON.parse(bodyText) : null;
      } catch {
        json = null;
      }
      resolve({ status: res.statusCode, json });
    });

    res.on("error", reject);
    app(req, res, reject);
    setImmediate(() => {
      if (payload) req.push(Buffer.from(payload));
      req.push(null);
    });
  });

const mockUserFindOne = (userRecord) => {
  const original = User.findOne;
  User.findOne = () => ({
    select() {
      return this;
    },
    populate() {
      return this;
    },
    async lean() {
      return userRecord;
    },
  });
  return () => {
    User.findOne = original;
  };
};

test("Express app enables trust proxy and PageVisit schema defines enriched fields and indexes", () => {
  assert.equal(app.get("trust proxy"), true);

  const doc = new PageVisit({
    path: " /pricing ",
    host: " WWW.JERVIX.COM ",
    visitorId: " v-123 ",
    ipAddress: "49.36.142.88",
    isp: "Reliance Jio",
    postalCode: "110001",
    systemName: "Apple Mac (macOS 15 · Apple Silicon / ARM64)",
    cpuCores: 8,
    memoryGb: 16,
  });
  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.ipAddress, "49.36.142.88");
  assert.equal(doc.isp, "Reliance Jio");
  assert.equal(doc.postalCode, "110001");
  assert.equal(doc.systemName, "Apple Mac (macOS 15 · Apple Silicon / ARM64)");
  assert.equal(doc.cpuCores, 8);
  assert.equal(doc.memoryGb, 16);
  assert.equal(doc.isBot, false);
  assert.equal(doc.botReason, null);

  const indexes = PageVisit.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.path === 1 && keys.visitedAt === -1));
  assert.ok(indexes.some(([keys]) => keys.path === 1 && keys.visitorId === 1));
  assert.ok(indexes.some(([keys]) => keys.locationLabel === 1 && keys.visitedAt === -1));
  assert.ok(indexes.some(([keys]) => keys.host === 1 && keys.visitedAt === -1));
  assert.ok(indexes.some(([keys]) => keys.systemName === 1 && keys.visitedAt === -1));
  assert.ok(indexes.some(([keys]) => keys.isBot === 1 && keys.visitedAt === -1));
});

test("isLikelyBot classifies headless browsers, crawler UAs, cloud ISPs, and direct burst traffic", () => {
  clearBurstTrackerForTest();

  assert.deepEqual(
    isLikelyBot(
      { headers: { "user-agent": "Mozilla/5.0 HeadlessChrome/130.0.0.0 Safari/537.36" }, body: {} },
      {},
    ),
    { isBot: true, botReason: "headless_signature" },
  );

  for (const ua of [
    "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
    "WhatsApp/2.23.20.0 A",
    "Googlebot/2.1 (+http://www.google.com/bot.html)",
    "curl/8.7.1",
    "python-requests/2.31.0",
    "axios/1.7.7",
  ]) {
    assert.deepEqual(
      isLikelyBot({ headers: { "user-agent": ua }, body: {} }, {}),
      { isBot: true, botReason: "ua_match" },
      `Expected ua_match for ${ua}`,
    );
  }

  for (const isp of ["Amazon Data Services India", "Meta Platforms, Inc.", "Google LLC", "DigitalOcean, LLC", "Cloudflare, Inc."]) {
    assert.deepEqual(
      isLikelyBot(
        { headers: { "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) Chrome/130.0.0.0" }, body: {} },
        { isp },
      ),
      { isBot: true, botReason: "cloud_isp" },
      `Expected cloud_isp for ${isp}`,
    );
  }

  // Non-direct referrer does not trigger burst_rate even across 6 paths.
  for (let i = 1; i <= 6; i += 1) {
    assert.deepEqual(
      isLikelyBot(
        {
          headers: { "user-agent": "Mozilla/5.0 Chrome/130.0.0.0", "cf-connecting-ip": "49.36.142.90" },
          body: { path: `/p-${i}`, referrer: "https://google.com" },
        },
        { isp: "Reliance Jio" },
      ),
      { isBot: false, botReason: null },
    );
  }

  // 6 distinct paths in 60s with Direct referrer triggers burst_rate on the 6th path.
  for (let i = 1; i <= 5; i += 1) {
    assert.deepEqual(
      isLikelyBot(
        {
          headers: { "user-agent": "Mozilla/5.0 Chrome/130.0.0.0", "cf-connecting-ip": "49.36.142.91" },
          body: { path: `/page-${i}`, referrer: "Direct" },
        },
        { isp: "Reliance Jio" },
      ),
      { isBot: false, botReason: null },
    );
  }
  assert.deepEqual(
    isLikelyBot(
      {
        headers: { "user-agent": "Mozilla/5.0 Chrome/130.0.0.0", "cf-connecting-ip": "49.36.142.91" },
        body: { path: "/page-6", referrer: "" },
      },
      { isp: "Reliance Jio" },
    ),
    { isBot: true, botReason: "burst_rate" },
  );

  clearBurstTrackerForTest();
});

test("extractClientIp prioritizes proxy headers and strips ::ffff: IPv4-mapped prefix", () => {
  assert.equal(
    extractClientIp({
      headers: {
        "cf-connecting-ip": "::ffff:49.36.142.88",
        "x-real-ip": "1.1.1.1",
        "x-forwarded-for": "2.2.2.2, 3.3.3.3",
      },
      ip: "4.4.4.4",
    }),
    "49.36.142.88",
  );

  assert.equal(
    extractClientIp({
      headers: {
        "x-real-ip": "203.0.113.5",
        "x-forwarded-for": "2.2.2.2, 3.3.3.3",
      },
    }),
    "203.0.113.5",
  );

  assert.equal(
    extractClientIp({
      headers: { "x-forwarded-for": "198.51.100.7, 10.0.0.1" },
      ip: "127.0.0.1",
    }),
    "198.51.100.7",
  );

  assert.equal(
    extractClientIp({
      headers: {},
      socket: { remoteAddress: "::ffff:127.0.0.1" },
    }),
    "127.0.0.1",
  );
});

test("parseUserAgentInfo derives systemName, osVersion, deviceModel, and architecture", () => {
  const macInfo = parseUserAgentInfo({
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_1_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    },
    body: {
      architecture: "arm64",
      cpuCores: 10,
      memoryGb: 16,
    },
  });
  assert.equal(macInfo.browser, "Chrome");
  assert.equal(macInfo.os, "macOS");
  assert.equal(macInfo.osVersion, "15.1.0");
  assert.equal(macInfo.systemName, "Apple Mac (macOS 15.1.0 · Apple Silicon / ARM64)");
  assert.equal(macInfo.cpuCores, 10);
  assert.equal(macInfo.memoryGb, 16);

  const androidInfo = parseUserAgentInfo({
    headers: {
      "user-agent":
        "Mozilla/5.0 (Linux; Android 14; SM-S918B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
    },
    body: {},
  });
  assert.equal(androidInfo.os, "Android");
  assert.equal(androidInfo.osVersion, "14");
  assert.equal(androidInfo.deviceModel, "SM-S918B");
  assert.equal(androidInfo.deviceType, "Mobile");
  assert.equal(androidInfo.systemName, "SM-S918B (Android 14)");
});

test("lookupIpGeolocation caches IP lookups and skips private/loopback IPs", async () => {
  clearGeoCacheForTest();
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;

  globalThis.fetch = async (url) => {
    fetchCount += 1;
    assert.match(url, /^https:\/\/ipapi\.co\/49\.36\.142\.88\/json\/$/);
    return new Response(
      JSON.stringify({
        city: "New Delhi",
        region: "Delhi",
        country_name: "India",
        postal: "110001",
        latitude: 28.6139,
        longitude: 77.209,
        org: "Reliance Jio Infocomm",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  };

  try {
    assert.equal(await lookupIpGeolocation("127.0.0.1"), null);
    assert.equal(await lookupIpGeolocation("192.168.1.10"), null);
    assert.equal(fetchCount, 0);

    const first = await lookupIpGeolocation("49.36.142.88");
    const second = await lookupIpGeolocation("49.36.142.88");
    assert.equal(fetchCount, 1);
    assert.deepEqual(first, second);
    assert.equal(first.city, "New Delhi");
    assert.equal(first.postalCode, "110001");
    assert.equal(first.isp, "Reliance Jio Infocomm");
  } finally {
    globalThis.fetch = originalFetch;
    clearGeoCacheForTest();
  }
});

test("POST /api/v1/analytics/visit ignores localhost, .local, and loopback IP without persisting", async () => {
  let createCalled = false;
  const originalCreate = PageVisit.create;
  PageVisit.create = async () => {
    createCalled = true;
    return {};
  };

  try {
    for (const reqSpec of [
      {
        url: "/api/v1/analytics/visit",
        headers: { "cf-connecting-ip": "49.36.142.88" },
        body: { path: "/", visitorId: "v-1", host: "localhost:5173" },
      },
      {
        url: "/api/analytics/visit",
        headers: { origin: "http://localhost:5173", "cf-connecting-ip": "49.36.142.88" },
        body: { path: "/", visitorId: "v-1" },
      },
      {
        url: "/api/v1/analytics/visit",
        headers: { referer: "http://[::1]:5173/pricing", "cf-connecting-ip": "49.36.142.88" },
        body: { path: "/pricing", visitorId: "v-1" },
      },
      {
        url: "/api/v1/analytics/visit",
        headers: { "cf-connecting-ip": "49.36.142.88" },
        body: { path: "/", visitorId: "v-1", host: "jervix.local" },
      },
      {
        url: "/api/v1/analytics/visit",
        headers: {},
        body: { path: "/", visitorId: "v-1", host: "www.jervix.com" },
      },
    ]) {
      const res = await invokeApp({ method: "POST", ...reqSpec });
      assert.equal(res.status, 200);
      assert.deepEqual(res.json, { success: true, ignored: "localhost" });
    }

    assert.equal(createCalled, false);
  } finally {
    PageVisit.create = originalCreate;
  }
});

test("POST /api/v1/analytics/visit enriches IP geo, system info, classifies bots without blocking, and ignores EXCLUDED_IPS", async () => {
  clearGeoCacheForTest();
  clearBurstTrackerForTest();
  const prevExcludedIps = process.env.EXCLUDED_IPS;
  process.env.EXCLUDED_IPS = "203.0.113.99";

  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response(
      JSON.stringify({
        city: "New Delhi",
        region: "Delhi",
        country_name: "India",
        postal: "110001",
        latitude: 28.6139,
        longitude: 77.209,
        org: "Bharti Airtel",
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );

  const originals = {
    create: PageVisit.create,
    countDocuments: PageVisit.countDocuments,
    distinct: PageVisit.distinct,
  };

  let createdDocs = [];
  let savedCount = 0;
  PageVisit.create = async (payload) => {
    createdDocs.push(payload);
    savedCount += 1;
    return payload;
  };
  PageVisit.countDocuments = async (filter) => {
    if (filter.visitorId && !filter.isPageRepeat && !filter.isRepeat) return 0;
    return savedCount;
  };
  PageVisit.distinct = async () => ["v-42"];

  try {
    const excludedByEnv = await invokeApp({
      method: "POST",
      url: "/api/v1/analytics/visit",
      headers: {
        origin: "https://www.jervix.com",
        "cf-connecting-ip": "203.0.113.99",
      },
      body: { path: "/pricing", visitorId: "v-admin" },
    });
    assert.equal(excludedByEnv.status, 200);
    assert.deepEqual(excludedByEnv.json, { success: true, ignored: "excluded" });

    const excludedByHeader = await invokeApp({
      method: "POST",
      url: "/api/v1/analytics/visit",
      headers: {
        origin: "https://www.jervix.com",
        "cf-connecting-ip": "49.36.142.88",
        "x-analytics-ignore": "true",
      },
      body: { path: "/pricing", visitorId: "v-admin" },
    });
    assert.equal(excludedByHeader.status, 200);
    assert.deepEqual(excludedByHeader.json, { success: true, ignored: "excluded" });
    assert.equal(createdDocs.length, 0);

    const ipGeoRes = await invokeApp({
      method: "POST",
      url: "/api/v1/analytics/visit",
      headers: {
        origin: "https://www.jervix.com",
        "x-forwarded-for": "::ffff:49.36.142.88, 10.0.0.5",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
      },
      body: {
        path: "/pricing",
        pageTitle: "Pricing",
        visitorId: "v-42",
        architecture: "arm64",
        cpuCores: 8,
        memoryGb: 16,
        language: "en-IN",
        timezone: "Asia/Kolkata",
      },
    });

    assert.equal(ipGeoRes.status, 200);
    assert.equal(ipGeoRes.json?.data?.isBot, false);
    assert.equal(ipGeoRes.json?.data?.botReason, null);
    assert.equal(createdDocs[0].ipAddress, "49.36.142.88");
    assert.equal(createdDocs[0].isp, "Bharti Airtel");
    assert.equal(createdDocs[0].postalCode, "110001");
    assert.equal(createdDocs[0].locationLabel, "New Delhi, Delhi, India");
    assert.equal(createdDocs[0].locationSource, "IP Geolocation");
    assert.equal(createdDocs[0].latitude, 28.6139);
    assert.equal(createdDocs[0].longitude, 77.209);
    assert.equal(createdDocs[0].systemName, "Apple Mac (macOS 15.0 · Apple Silicon / ARM64)");
    assert.equal(createdDocs[0].language, "en-IN");
    assert.equal(createdDocs[0].isBot, false);
    assert.equal(createdDocs[0].botReason, null);

    const browserGeoRes = await invokeApp({
      method: "POST",
      url: "/api/analytics/visit",
      headers: {
        origin: "https://www.jervix.com",
        "cf-connecting-ip": "49.36.142.88",
      },
      body: {
        path: "/contact",
        visitorId: "v-43",
        latitude: 12.9716,
        longitude: 77.5946,
        systemName: "Windows 11 PC · x64",
      },
    });

    assert.equal(browserGeoRes.status, 200);
    assert.equal(createdDocs[1].locationSource, "Browser Geolocation");
    assert.equal(createdDocs[1].latitude, 12.9716);
    assert.equal(createdDocs[1].longitude, 77.5946);
    assert.equal(createdDocs[1].systemName, "Windows 11 PC · x64");

    // Crawler / social preview bots return 200 OK and get logged with isBot=true.
    const metaBotRes = await invokeApp({
      method: "POST",
      url: "/api/v1/analytics/visit",
      headers: {
        origin: "https://www.jervix.com",
        "cf-connecting-ip": "49.36.142.88",
        "user-agent": "facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)",
      },
      body: { path: "/", visitorId: "meta-bot" },
    });

    assert.equal(metaBotRes.status, 200);
    assert.equal(metaBotRes.json?.success, true);
    assert.equal(metaBotRes.json?.data?.isBot, true);
    assert.equal(metaBotRes.json?.data?.botReason, "ua_match");
    assert.equal(createdDocs[2].isBot, true);
    assert.equal(createdDocs[2].botReason, "ua_match");
  } finally {
    globalThis.fetch = originalFetch;
    clearGeoCacheForTest();
    clearBurstTrackerForTest();
    if (prevExcludedIps !== undefined) {
      process.env.EXCLUDED_IPS = prevExcludedIps;
    } else {
      delete process.env.EXCLUDED_IPS;
    }
    PageVisit.create = originals.create;
    PageVisit.countDocuments = originals.countDocuments;
    PageVisit.distinct = originals.distinct;
  }
});

test("GET /api/v1/analytics/dashboard returns summary, dailyTrend, pages, locations, systems, browsers, and recentVisits", async () => {
  assert.equal((await invokeApp({ method: "GET", url: "/api/v1/analytics/dashboard" })).status, 401);

  const restoreAdmin = mockUserFindOne({
    _id: "6b213e1ff1f5b2027d9bcc19",
    email: "admin@jervix.com",
    tokenVersion: 0,
    organizationId: "6a5bad78359063372d85414c",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  const originals = {
    aggregate: PageVisit.aggregate,
    find: PageVisit.find,
  };

  let aggIndex = 0;
  const capturedPipelines = [];
  const todayKey = new Date(Date.now() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);

  PageVisit.aggregate = async (pipeline) => {
    capturedPipelines.push(pipeline);
    aggIndex += 1;
    switch (aggIndex) {
      case 1:
        return [{ totalVisits: 25, uniqueVisitors: 15, repeatVisits: 10 }];
      case 2:
        return [{ date: todayKey, totalVisits: 5, uniqueVisitors: 4, repeatVisits: 1 }];
      case 3:
        return [{ path: "/", pageTitle: "Home", totalVisits: 15, uniqueVisitors: 10, repeatVisits: 5, lastVisitedAt: "2026-12-21T18:00:00.000Z" }];
      case 4:
        return [{ locationLabel: "New Delhi, Delhi, India", city: "New Delhi", region: "Delhi", country: "India", postalCode: "110001", totalVisits: 12, uniqueVisitors: 8, repeatVisits: 4, topPath: "/", lastVisitedAt: "2026-12-21T18:00:00.000Z" }];
      case 5:
        return [{ systemName: "Apple Mac (macOS 15 · Apple Silicon / ARM64)", os: "macOS", osVersion: "15", deviceModel: "", deviceType: "Desktop", architecture: "ARM64", totalVisits: 11, uniqueVisitors: 7, repeatVisits: 4, lastVisitedAt: "2026-12-21T18:00:00.000Z" }];
      case 6:
        return [{ browserLabel: "Chrome • macOS • Desktop", browser: "Chrome", os: "macOS", deviceType: "Desktop", totalVisits: 14, uniqueVisitors: 9, repeatVisits: 5, lastVisitedAt: "2026-12-21T18:00:00.000Z" }];
      case 7:
        return [{ key: "/", items: [{ locationLabel: "New Delhi, Delhi, India", count: 9 }] }];
      case 8:
        return [{ key: "/", items: [{ systemName: "Apple Mac (macOS 15 · Apple Silicon / ARM64)", count: 8 }] }];
      case 9:
        return [{ key: "/", items: [{ browserLabel: "Chrome • macOS • Desktop", count: 10 }] }];
      case 10:
        return [{ key: "New Delhi, Delhi, India", items: [{ browserLabel: "Chrome • macOS • Desktop", count: 8 }] }];
      case 11:
        return [{ key: "New Delhi, Delhi, India", items: [{ systemName: "Apple Mac (macOS 15 · Apple Silicon / ARM64)", count: 7 }] }];
      case 12:
        return [{ key: "Apple Mac (macOS 15 · Apple Silicon / ARM64)", top: "Chrome • macOS • Desktop" }];
      case 13:
        return [{ key: "Apple Mac (macOS 15 · Apple Silicon / ARM64)", top: "New Delhi, Delhi, India" }];
      case 14:
        return [{ key: "Chrome • macOS • Desktop", top: "New Delhi, Delhi, India" }];
      default:
        return [];
    }
  };

  let capturedLimit = null;
  PageVisit.find = () => ({
    sort() { return this; },
    limit(n) {
      capturedLimit = n;
      return this;
    },
    async lean() {
      return [{ _id: "v1", path: "/", ipAddress: "49.36.142.88", systemName: "Apple Mac (macOS 15 · Apple Silicon / ARM64)" }];
    },
  });

  try {
    const token = signAccessToken("6b213e1ff1f5b2027d9bcc19", 0);
    const res = await invokeApp({
      method: "GET",
      url: "/api/v1/analytics/dashboard?days=all&search=49.36",
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json?.success, true);
    assert.equal(capturedLimit, 200);
    assert.equal(capturedPipelines.length, 14);
    assert.equal(capturedPipelines[0][0].$match.visitedAt, undefined);
    assert.deepEqual(res.json?.data?.summary, {
      totalVisits: 25,
      uniqueVisitors: 15,
      repeatVisits: 10,
      repeatRate: 40,
      topPage: "/",
      topLocation: "New Delhi, Delhi, India",
      topBrowser: "Chrome • macOS • Desktop",
      topSystem: "Apple Mac (macOS 15 · Apple Silicon / ARM64)",
    });
    assert.equal(res.json?.data?.dailyTrend?.length, 14);
    assert.equal(res.json?.data?.dailyTrend[13].totalVisits, 5);
    assert.equal(res.json?.data?.pages[0].topSystems[0].count, 8);
    assert.equal(res.json?.data?.locations[0].postalCode, "110001");
    assert.equal(res.json?.data?.systems[0].topBrowser, "Chrome • macOS • Desktop");
    assert.equal(res.json?.data?.browsers[0].topLocation, "New Delhi, Delhi, India");
    assert.equal(res.json?.data?.recentVisits?.length, 1);
  } finally {
    restoreAdmin();
    PageVisit.aggregate = originals.aggregate;
    PageVisit.find = originals.find;
  }
});

test("buildDashboardMatch filters humans by default and supports includeBots, type, and EXCLUDED_IPS", () => {
  const prevExcludedIps = process.env.EXCLUDED_IPS;
  delete process.env.EXCLUDED_IPS;

  try {
    const allMatch = buildDashboardMatch({ days: "all", search: "Jio" });
    assert.equal(allMatch.visitedAt, undefined);
    assert.deepEqual(allMatch.isBot, { $ne: true });
    assert.deepEqual(allMatch.host, { $nin: ["localhost", "127.0.0.1", "::1", "[::1]"] });
    assert.deepEqual(allMatch.ipAddress, { $nin: ["127.0.0.1", "::1", "::ffff:127.0.0.1", "localhost"] });
    assert.ok(allMatch.$or.some((clause) => clause.isp?.test("Jio")));

    const ipMatch = buildDashboardMatch({ days: "all", search: "49.36" });
    assert.ok(ipMatch.$or.some((clause) => clause.ipAddress?.test("49.36.142.88")));

    const botsOnlyMatch = buildDashboardMatch({ type: "bots" });
    assert.equal(botsOnlyMatch.isBot, true);

    const includeBotsMatch = buildDashboardMatch({ includeBots: "true" });
    assert.equal(includeBotsMatch.isBot, undefined);

    const allTypeMatch = buildDashboardMatch({ type: "all" });
    assert.equal(allTypeMatch.isBot, undefined);

    process.env.EXCLUDED_IPS = "203.0.113.99, ::ffff:198.51.100.1";
    const excludedMatch = buildDashboardMatch({ days: "7", path: "/about" });
    assert.ok(excludedMatch.visitedAt.$gte instanceof Date);
    assert.equal(excludedMatch.path, "/about");
    assert.ok(excludedMatch.ipAddress.$nin.includes("203.0.113.99"));
    assert.ok(excludedMatch.ipAddress.$nin.includes("198.51.100.1"));

    assert.throws(
      () => buildDashboardMatch({ days: "invalid" }),
      (err) => err.statusCode === 400,
    );
    assert.throws(
      () => buildDashboardMatch({ type: "robots" }),
      (err) => err.statusCode === 400,
    );
  } finally {
    if (prevExcludedIps !== undefined) {
      process.env.EXCLUDED_IPS = prevExcludedIps;
    } else {
      delete process.env.EXCLUDED_IPS;
    }
  }
});
