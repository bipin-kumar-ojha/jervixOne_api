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
  extractClientIp,
  extractVisitLocation,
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

test("PageVisit schema defines fields, defaults, and analytics indexes", () => {
  const doc = new PageVisit({
    path: " /pricing ",
    host: " WWW.JERVIX.COM ",
    visitorId: " v-123 ",
  });
  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.path, "/pricing");
  assert.equal(doc.host, "www.jervix.com");
  assert.equal(doc.visitorId, "v-123");
  assert.equal(doc.isRepeat, false);
  assert.equal(doc.isPageRepeat, false);
  assert.equal(doc.visitNumber, 1);
  assert.equal(doc.pageVisitNumber, 1);
  assert.equal(doc.browser, "");
  assert.equal(doc.os, "");
  assert.equal(doc.deviceType, "");
  assert.equal(doc.browserLabel, "");
  assert.equal(doc.userAgent, "");
  assert.ok(doc.visitedAt instanceof Date);

  const indexes = PageVisit.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.path === 1 && keys.visitedAt === -1));
  assert.ok(indexes.some(([keys]) => keys.path === 1 && keys.visitorId === 1));
  assert.ok(indexes.some(([keys]) => keys.locationLabel === 1 && keys.visitedAt === -1));
  assert.ok(indexes.some(([keys]) => keys.host === 1 && keys.visitedAt === -1));
});

test("extractClientIp, extractVisitLocation, and parseUserAgentInfo resolve metadata cleanly", () => {
  assert.equal(
    extractClientIp({ headers: { "x-forwarded-for": "203.0.113.10, 10.0.0.1" }, ip: "127.0.0.1" }),
    "203.0.113.10",
  );
  assert.equal(extractClientIp({ headers: {}, ip: "127.0.0.1" }), "127.0.0.1");

  const vercelLoc = extractVisitLocation(
    {
      headers: {
        "x-vercel-ip-city": "New%20Delhi",
        "x-vercel-ip-country-region": "DL",
        "x-vercel-ip-country": "in",
      },
    },
    "Asia/Kolkata",
  );
  assert.deepEqual(vercelLoc, {
    city: "New Delhi",
    region: "DL",
    country: "IN",
    label: "New Delhi, DL, IN",
    timezone: "Asia/Kolkata",
  });

  const uaChromeMac = parseUserAgentInfo({
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
    },
    body: {},
  });
  assert.equal(uaChromeMac.browser, "Chrome");
  assert.equal(uaChromeMac.os, "macOS");
  assert.equal(uaChromeMac.deviceType, "Desktop");
  assert.equal(uaChromeMac.browserLabel, "Chrome • macOS • Desktop");

  const uaSafariIos = parseUserAgentInfo({
    headers: {
      "user-agent":
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
    },
    body: {},
  });
  assert.equal(uaSafariIos.browser, "Safari");
  assert.equal(uaSafariIos.os, "iOS");
  assert.equal(uaSafariIos.deviceType, "Mobile");
  assert.equal(uaSafariIos.browserLabel, "Safari • iOS • Mobile");
});

test("POST /api/v1/analytics/visit ignores localhost, 127.0.0.1, and ::1 without persisting", async () => {
  let createCalled = false;
  const originalCreate = PageVisit.create;
  PageVisit.create = async () => {
    createCalled = true;
    return {};
  };

  try {
    const byBodyHost = await invokeApp({
      method: "POST",
      url: "/api/v1/analytics/visit",
      body: { path: "/", visitorId: "v-1", host: "127.0.0.1:5173" },
    });
    assert.equal(byBodyHost.status, 200);
    assert.deepEqual(byBodyHost.json, { success: true, ignored: "localhost" });

    const byOrigin = await invokeApp({
      method: "POST",
      url: "/api/analytics/visit",
      headers: { origin: "http://localhost:5173" },
      body: { path: "/", visitorId: "v-1" },
    });
    assert.equal(byOrigin.status, 200);
    assert.deepEqual(byOrigin.json, { success: true, ignored: "localhost" });

    const byReferer = await invokeApp({
      method: "POST",
      url: "/api/v1/analytics/visit",
      headers: { referer: "http://[::1]:5173/pricing" },
      body: { path: "/pricing", visitorId: "v-1" },
    });
    assert.equal(byReferer.status, 200);
    assert.deepEqual(byReferer.json, { success: true, ignored: "localhost" });

    assert.equal(createCalled, false);
  } finally {
    PageVisit.create = originalCreate;
  }
});

test("POST /api/v1/analytics/visit saves browser, location, and visit numbers", async () => {
  const invalid = await invokeApp({
    method: "POST",
    url: "/api/v1/analytics/visit",
    body: { path: "   ", host: "www.jervix.com" },
  });
  assert.equal(invalid.status, 400);

  const originals = {
    create: PageVisit.create,
    countDocuments: PageVisit.countDocuments,
    distinct: PageVisit.distinct,
  };

  let createdDoc = null;
  let createCompleted = false;
  PageVisit.create = async (payload) => {
    createdDoc = payload;
    createCompleted = true;
    return payload;
  };
  PageVisit.countDocuments = async (filter) => {
    if (!createCompleted) {
      // prior counts before inserting
      if (filter.visitorId && filter.path) return 0; // first visit to /pricing
      if (filter.visitorId) return 2; // 2 prior site visits
      return 0;
    }
    if (filter.path === "/pricing" && filter.isPageRepeat) return 3;
    if (filter.path === "/pricing") return 12;
    if (filter.isRepeat) return 8;
    return 40;
  };
  PageVisit.distinct = async () => ["v-1", "v-2", "v-3", "v-4"];

  try {
    const res = await invokeApp({
      method: "POST",
      url: "/api/analytics/visit",
      headers: {
        origin: "https://www.jervix.com",
        "user-agent":
          "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        "x-forwarded-for": "198.51.100.2, 10.0.0.5",
        "x-vercel-ip-city": "Bengaluru",
        "x-vercel-ip-country-region": "KA",
        "x-vercel-ip-country": "IN",
      },
      body: {
        path: "/pricing",
        pageTitle: "Pricing - Jervix",
        visitorId: "visitor-42",
        sessionId: "sess-1",
        timezone: "Asia/Kolkata",
        referrer: "https://google.com",
        screen: "1440x900",
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json?.success, true);
    assert.equal(createdDoc.host, "www.jervix.com");
    assert.equal(createdDoc.ip, "198.51.100.2");
    assert.equal(createdDoc.isRepeat, true);
    assert.equal(createdDoc.isPageRepeat, false);
    assert.equal(createdDoc.visitNumber, 3);
    assert.equal(createdDoc.pageVisitNumber, 1);
    assert.equal(createdDoc.browser, "Chrome");
    assert.equal(createdDoc.os, "macOS");
    assert.equal(createdDoc.deviceType, "Desktop");
    assert.equal(createdDoc.browserLabel, "Chrome • macOS • Desktop");
    assert.equal(createdDoc.locationLabel, "Bengaluru, KA, IN");
    assert.deepEqual(res.json?.data, {
      path: "/pricing",
      pageVisits: 12,
      pageUniqueVisitors: 4,
      pageRepeatVisits: 3,
      siteTotalVisits: 40,
      siteRepeatVisits: 8,
      visitNumber: 3,
      pageVisitNumber: 1,
      browser: {
        browser: "Chrome",
        os: "macOS",
        deviceType: "Desktop",
        label: "Chrome • macOS • Desktop",
      },
      location: {
        city: "Bengaluru",
        region: "KA",
        country: "IN",
        label: "Bengaluru, KA, IN",
      },
    });
  } finally {
    PageVisit.create = originals.create;
    PageVisit.countDocuments = originals.countDocuments;
    PageVisit.distinct = originals.distinct;
  }
});

test("GET /api/v1/analytics/summary returns public counts excluding localhost", async () => {
  const originals = {
    countDocuments: PageVisit.countDocuments,
    distinct: PageVisit.distinct,
  };

  let capturedFilter = null;
  PageVisit.countDocuments = async (filter) => {
    if (filter.path === "/about" && !filter.isPageRepeat) {
      capturedFilter = filter;
    }
    if (filter.path === "/about" && filter.isPageRepeat) return 2;
    if (filter.path === "/about") return 9;
    if (filter.isRepeat) return 15;
    return 50;
  };
  PageVisit.distinct = async () => ["v-1", "v-2", "v-3"];

  try {
    const res = await invokeApp({
      method: "GET",
      url: "/api/v1/analytics/summary?path=/about",
    });

    assert.equal(res.status, 200);
    assert.deepEqual(capturedFilter.host, { $nin: ["localhost", "127.0.0.1", "::1"] });
    assert.deepEqual(res.json, {
      success: true,
      data: {
        path: "/about",
        pageVisits: 9,
        pageUniqueVisitors: 3,
        pageRepeatVisits: 2,
        siteTotalVisits: 50,
        siteRepeatVisits: 15,
      },
    });
  } finally {
    PageVisit.countDocuments = originals.countDocuments;
    PageVisit.distinct = originals.distinct;
  }
});

test("GET /api/v1/analytics/dashboard enforces admin auth and returns pages, locations, browsers, and breakdowns", async () => {
  assert.equal((await invokeApp({ method: "GET", url: "/api/v1/analytics/dashboard" })).status, 401);

  const restoreNonAdmin = mockUserFindOne({
    _id: "507f1f77bcf86cd799439011",
    email: "user@jervix.com",
    tokenVersion: 0,
    organizationId: "507f1f77bcf86cd799439012",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  try {
    const nonAdminToken = signAccessToken("507f1f77bcf86cd799439011", 0);
    assert.equal(
      (
        await invokeApp({
          method: "GET",
          url: "/api/v1/analytics/dashboard",
          headers: { Authorization: `Bearer ${nonAdminToken}` },
        })
      ).status,
      403,
    );
  } finally {
    restoreNonAdmin();
  }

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

  let aggCall = 0;
  const capturedPipelines = [];
  PageVisit.aggregate = async (pipeline) => {
    capturedPipelines.push(pipeline);
    aggCall += 1;
    if (aggCall === 1) {
      return [{ totalVisits: 25, uniqueVisitors: 15, repeatVisits: 10 }];
    }
    if (aggCall === 2) {
      return [
        {
          path: "/",
          pageTitle: "Jervix Home",
          totalVisits: 15,
          uniqueVisitors: 10,
          repeatVisits: 5,
          lastVisitedAt: "2026-12-21T06:00:00.000Z",
        },
      ];
    }
    if (aggCall === 3) {
      return [
        {
          locationLabel: "New Delhi, DL, IN",
          totalVisits: 12,
          uniqueVisitors: 8,
          repeatVisits: 4,
          topPath: "/",
          lastVisitedAt: "2026-12-21T06:00:00.000Z",
        },
      ];
    }
    if (aggCall === 4) {
      return [
        {
          browserLabel: "Chrome • macOS • Desktop",
          browser: "Chrome",
          os: "macOS",
          deviceType: "Desktop",
          totalVisits: 14,
          uniqueVisitors: 9,
          repeatVisits: 5,
          topPath: "/",
          lastVisitedAt: "2026-12-21T06:00:00.000Z",
        },
      ];
    }
    if (aggCall === 5) {
      return [{ key: "/", items: [{ browserLabel: "Chrome • macOS • Desktop", count: 10 }] }];
    }
    if (aggCall === 6) {
      return [{ key: "/", items: [{ locationLabel: "New Delhi, DL, IN", count: 9 }] }];
    }
    return [{ key: "New Delhi, DL, IN", items: [{ browserLabel: "Chrome • macOS • Desktop", count: 8 }] }];
  };

  let capturedLimit = null;
  PageVisit.find = () => ({
    sort() {
      return this;
    },
    limit(n) {
      capturedLimit = n;
      return this;
    },
    async lean() {
      return [{ _id: "v1", path: "/", locationLabel: "New Delhi, DL, IN", browserLabel: "Chrome • macOS • Desktop" }];
    },
  });

  try {
    const token = signAccessToken("6b213e1ff1f5b2027d9bcc19", 0);
    const res = await invokeApp({
      method: "GET",
      url: "/api/v1/analytics/dashboard?days=7&path=/&search=Delhi",
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json?.success, true);
    assert.equal(capturedLimit, 100);
    assert.equal(capturedPipelines.length, 7);
    assert.deepEqual(capturedPipelines[0][0].$match.host, { $nin: ["localhost", "127.0.0.1", "::1"] });
    assert.equal(capturedPipelines[0][0].$match.path, "/");
    assert.ok(capturedPipelines[0][0].$match.visitedAt.$gte);
    assert.deepEqual(res.json?.data?.summary, {
      totalVisits: 25,
      uniqueVisitors: 15,
      repeatVisits: 10,
      repeatRate: 40,
      topPage: "/",
      topLocation: "New Delhi, DL, IN",
      topBrowser: "Chrome • macOS • Desktop",
    });
    assert.deepEqual(res.json?.data?.pages[0].topBrowsers, [
      { browserLabel: "Chrome • macOS • Desktop", count: 10 },
    ]);
    assert.deepEqual(res.json?.data?.pages[0].topLocations, [
      { locationLabel: "New Delhi, DL, IN", count: 9 },
    ]);
    assert.deepEqual(res.json?.data?.locations[0].topBrowsers, [
      { browserLabel: "Chrome • macOS • Desktop", count: 8 },
    ]);
    assert.equal(res.json?.data?.browsers?.length, 1);
    assert.equal(res.json?.data?.recentVisits?.length, 1);
  } finally {
    restoreAdmin();
    PageVisit.aggregate = originals.aggregate;
    PageVisit.find = originals.find;
  }
});

test("buildDashboardMatch excludes localhost, escapes regex, and validates days", () => {
  const match = buildDashboardMatch({ days: "30", path: "/pricing", search: "New+Delhi" });
  assert.deepEqual(match.host, { $nin: ["localhost", "127.0.0.1", "::1"] });
  assert.equal(match.path, "/pricing");
  assert.ok(match.visitedAt.$gte instanceof Date);
  assert.equal(match.$or[3].locationLabel.test("New+Delhi"), true);

  assert.throws(
    () => buildDashboardMatch({ days: "0" }),
    (err) => err.statusCode === 400,
  );
});
