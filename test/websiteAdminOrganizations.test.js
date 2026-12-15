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
const { default: Organization } = await import("../src/models/organization.model.js");
const { requireWebsiteAdmin } = await import("../src/middlewares/auth.middleware.js");
const { buildOrganizationFilters } = await import("../src/controllers/org.controller.js");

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

const invokeApp = ({ method = "GET", url = "/", headers = {} } = {}) =>
  new Promise((resolve, reject) => {
    const reqSocket = new PassThrough();
    reqSocket.remoteAddress = "127.0.0.1";
    const resSocket = new PassThrough();

    const req = new http.IncomingMessage(reqSocket);
    req.method = method;
    req.url = url;
    req.headers = Object.fromEntries(
      Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]),
    );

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
      resolve({
        status: res.statusCode,
        headers: res.getHeaders(),
        bodyText,
        json,
      });
    });

    res.on("error", reject);
    app(req, res, reject);
    reqSocket.end();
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

test("organization admin endpoints return 401 when unauthenticated", async () => {
  for (const path of ["/api/v1/organizations", "/api/organizations", "/api/v1/org/all"]) {
    const response = await invokeApp({ url: path });
    assert.equal(response.status, 401, `Expected 401 for ${path}`);
  }
});

test("organization admin endpoints return 403 for non-admin@jervix.com users", async () => {
  const restoreUser = mockUserFindOne({
    _id: "507f1f77bcf86cd799439011",
    email: "user@jervix.com",
    tokenVersion: 0,
    organizationId: "507f1f77bcf86cd799439012",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  try {
    const token = signAccessToken("507f1f77bcf86cd799439011", 0);
    for (const path of ["/api/v1/organizations", "/api/organizations", "/api/v1/org/all"]) {
      const response = await invokeApp({
        url: path,
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 403, `Expected 403 for ${path}`);
      assert.equal(response.json?.success, false);
    }
  } finally {
    restoreUser();
  }
});

test("requireWebsiteAdmin falls back to User lookup when req.user.email is omitted", async () => {
  const originalFindById = User.findById;
  User.findById = () => ({
    select() {
      return this;
    },
    async lean() {
      return { _id: "507f1f77bcf86cd799439099", email: "ADMIN@JERVIX.COM" };
    },
  });

  try {
    let nextErr;
    await requireWebsiteAdmin(
      { user: { _id: "507f1f77bcf86cd799439099" } },
      {},
      (err) => {
        nextErr = err;
      },
    );
    assert.equal(nextErr, undefined);
  } finally {
    User.findById = originalFindById;
  }
});

test("admin@jervix.com receives 200 with all organizations on all mounted paths", async () => {
  const sampleOrgs = [
    {
      _id: "6a5bad78359063372d85414c",
      name: "Jervix Technologies",
      orgCode: "ORG-9BB242",
      plan: "free",
      platformStatus: "active",
      subscriptionStatus: "active",
      ownerId: { _id: "6b213e1ff1f5b2027d9bcc19", name: "Admin", email: "admin@jervix.com" },
      headOfficeLocationId: null,
    },
  ];

  const restoreUser = mockUserFindOne({
    _id: "6b213e1ff1f5b2027d9bcc19",
    email: "admin@jervix.com",
    tokenVersion: 0,
    organizationId: "6a5bad78359063372d85414c",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  const recordedQueries = [];
  const originalOrgFind = Organization.find;
  Organization.find = (filter) => {
    const queryLog = { filter, sort: null, populates: [] };
    recordedQueries.push(queryLog);
    return {
      sort(sortArg) {
        queryLog.sort = sortArg;
        return this;
      },
      populate(path, select) {
        queryLog.populates.push([path, select]);
        return this;
      },
      async lean() {
        return sampleOrgs;
      },
    };
  };

  try {
    const token = signAccessToken("6b213e1ff1f5b2027d9bcc19", 0);
    for (const path of [
      "/api/v1/organizations",
      "/api/organizations",
      "/api/v1/org/all",
    ]) {
      const response = await invokeApp({
        url: path,
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(response.status, 200, `Expected 200 for ${path}`);
      assert.equal(response.json?.success, true);
      assert.equal(response.json?.total, 1);
      assert.deepEqual(response.json?.data, sampleOrgs);
    }

    assert.equal(recordedQueries.length, 3);
    for (const q of recordedQueries) {
      assert.deepEqual(q.filter, {});
      assert.deepEqual(q.sort, { createdAt: -1 });
      assert.deepEqual(q.populates, [
        ["ownerId", "name email"],
        ["headOfficeLocationId", "name city"],
      ]);
    }
  } finally {
    restoreUser();
    Organization.find = originalOrgFind;
  }
});

test("buildOrganizationFilters handles search and status filters safely", () => {
  assert.deepEqual(buildOrganizationFilters({}), {});

  const filters = buildOrganizationFilters({
    search: "  Jervix+One ",
    platformStatus: "ACTIVE",
    plan: "Pro",
    subscriptionStatus: "inactive",
  });

  assert.equal(filters.platformStatus, "active");
  assert.equal(filters.plan, "pro");
  assert.equal(filters.subscriptionStatus, "inactive");
  assert.equal(filters.$or.length, 6);
  assert.equal(filters.$or[0].name.test("Jervix+One"), true);
});

test("Organization schema excludes storage keys by default", () => {
  assert.equal(Organization.schema.path("logoStorageKey").options.select, false);
  assert.equal(Organization.schema.path("coverImageStorageKey").options.select, false);
});

test("CORS allows website and local dev origins with credentials and Authorization header", async () => {
  for (const origin of [
    "https://www.jervix.com",
    "https://jervix.com",
    "http://localhost:5173",
    "http://localhost:4173",
  ]) {
    const response = await invokeApp({
      method: "OPTIONS",
      url: "/api/v1/organizations",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "Authorization",
      },
    });
    assert.equal(response.status, 204, `Expected 204 preflight for ${origin}`);
    assert.equal(response.headers["access-control-allow-origin"], origin);
    assert.equal(response.headers["access-control-allow-credentials"], "true");
    assert.match(String(response.headers["access-control-allow-headers"] || ""), /Authorization/i);
  }
});
