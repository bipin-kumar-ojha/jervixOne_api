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
const { default: DemoRequest, DEMO_REQUEST_STATUSES } = await import("../src/models/demoRequest.model.js");
const { buildDemoRequestFilters } = await import("../src/controllers/demoRequest.controller.js");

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
      resolve({ status: res.statusCode, headers: res.getHeaders(), json });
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

test("DemoRequest schema defines expected fields, enum, defaults, and indexes", () => {
  const doc = new DemoRequest({
    founderName: "  Jane Doe  ",
    companyName: "  Acme Corp  ",
    businessInfo: "  SaaS platform  ",
    whatsapp: "  +91 9876543210  ",
  });

  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.founderName, "Jane Doe");
  assert.equal(doc.companyName, "Acme Corp");
  assert.equal(doc.businessInfo, "SaaS platform");
  assert.equal(doc.whatsapp, "+91 9876543210");
  assert.equal(doc.source, "home_page");
  assert.equal(doc.utmSource, "");
  assert.equal(doc.utmMedium, "");
  assert.equal(doc.utmCampaign, "");
  assert.equal(doc.status, "pending");
  assert.deepEqual(DEMO_REQUEST_STATUSES, [
    "pending",
    "in_progress",
    "preview_live",
    "converted",
    "closed",
  ]);

  const indexes = DemoRequest.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.createdAt === -1 && Object.keys(keys).length === 1));
  assert.ok(
    indexes.some(
      ([keys]) => keys.source === 1 && keys.status === 1 && keys.createdAt === -1,
    ),
  );
});

test("POST /api/v1/demo-requests rejects missing or blank required fields with 400", async () => {
  const res = await invokeApp({
    method: "POST",
    url: "/api/v1/demo-requests",
    body: {
      founderName: "   ",
      companyName: "Acme Corp",
      businessInfo: "IT Services",
    },
  });

  assert.equal(res.status, 400);
  assert.equal(res.json?.success, false);
});

test("POST /api/v1/demo-requests saves trimmed payload with default source and visiting_card utm fallback", async () => {
  const createdPayloads = [];
  const originalCreate = DemoRequest.create;
  DemoRequest.create = async (payload) => {
    createdPayloads.push(payload);
    return {
      _id: "6b213e1ff1f5b2027d9bcc99",
      ...payload,
      createdAt: "2026-12-16T15:11:40.000Z",
    };
  };

  try {
    const homeRes = await invokeApp({
      method: "POST",
      url: "/api/v1/demo-requests",
      body: {
        founderName: "  Jane Doe ",
        companyName: " Acme Corp ",
        businessInfo: " B2B HR software ",
        whatsapp: " +91 9876543210 ",
        utmMedium: " cpc ",
        utmCampaign: " launch ",
      },
    });

    assert.equal(homeRes.status, 201);
    assert.equal(homeRes.json?.success, true);
    assert.equal(homeRes.json?.message, "Demo preview request saved successfully.");
    assert.equal(createdPayloads[0].source, "home_page");
    assert.equal(createdPayloads[0].status, "pending");
    assert.equal(createdPayloads[0].founderName, "Jane Doe");
    assert.equal(createdPayloads[0].utmMedium, "cpc");
    assert.equal(createdPayloads[0].utmCampaign, "launch");

    const cardRes = await invokeApp({
      method: "POST",
      url: "/api/v1/demo-requests",
      body: {
        founderName: "John",
        companyName: "Beta LLC",
        businessInfo: "Consulting",
        whatsapp: "9876543210",
        utmSource: " visiting_card ",
      },
    });

    assert.equal(cardRes.status, 201);
    assert.equal(createdPayloads[1].source, "visiting_card");
    assert.equal(createdPayloads[1].utmSource, "visiting_card");
  } finally {
    DemoRequest.create = originalCreate;
  }
});

test("GET and PATCH /api/v1/demo-requests enforce auth and admin@jervix.com restriction", async () => {
  const unauthGet = await invokeApp({ method: "GET", url: "/api/v1/demo-requests" });
  assert.equal(unauthGet.status, 401);

  const unauthPatch = await invokeApp({
    method: "PATCH",
    url: "/api/v1/demo-requests/6b213e1ff1f5b2027d9bcc99",
    body: { status: "in_progress" },
  });
  assert.equal(unauthPatch.status, 401);

  const restoreUser = mockUserFindOne({
    _id: "507f1f77bcf86cd799439011",
    email: "user@jervix.com",
    tokenVersion: 0,
    organizationId: "507f1f77bcf86cd799439012",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  try {
    const token = signAccessToken("507f1f77bcf86cd799439011", 0);
    const nonAdminGet = await invokeApp({
      method: "GET",
      url: "/api/v1/demo-requests",
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(nonAdminGet.status, 403);

    const nonAdminPatch = await invokeApp({
      method: "PATCH",
      url: "/api/v1/demo-requests/6b213e1ff1f5b2027d9bcc99",
      headers: { Authorization: `Bearer ${token}` },
      body: { status: "in_progress" },
    });
    assert.equal(nonAdminPatch.status, 403);
  } finally {
    restoreUser();
  }
});

test("GET and PATCH /api/v1/demo-requests work for admin@jervix.com", async () => {
  const restoreUser = mockUserFindOne({
    _id: "6b213e1ff1f5b2027d9bcc19",
    email: "admin@jervix.com",
    tokenVersion: 0,
    organizationId: "6a5bad78359063372d85414c",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  const sampleItems = [
    {
      _id: "6b213e1ff1f5b2027d9bcc99",
      founderName: "Jane Doe",
      companyName: "Acme Corp",
      businessInfo: "B2B SaaS",
      whatsapp: "+91 9876543210",
      source: "visiting_card",
      status: "pending",
    },
  ];

  const originals = {
    find: DemoRequest.find,
    countDocuments: DemoRequest.countDocuments,
    findByIdAndUpdate: DemoRequest.findByIdAndUpdate,
  };

  let capturedFind;
  DemoRequest.find = (filters) => {
    capturedFind = { filters, sort: null, skip: null, limit: null };
    return {
      sort(arg) {
        capturedFind.sort = arg;
        return this;
      },
      skip(arg) {
        capturedFind.skip = arg;
        return this;
      },
      limit(arg) {
        capturedFind.limit = arg;
        return this;
      },
      async lean() {
        return sampleItems;
      },
    };
  };
  DemoRequest.countDocuments = async () => 1;
  DemoRequest.findByIdAndUpdate = async (id, update) =>
    id === "6b213e1ff1f5b2027d9bcc99" ? { ...sampleItems[0], ...update } : null;

  try {
    const token = signAccessToken("6b213e1ff1f5b2027d9bcc19", 0);

    const listRes = await invokeApp({
      method: "GET",
      url: "/api/v1/demo-requests?status=pending&source=visiting_card&search=Acme&page=2&limit=10",
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(listRes.status, 200);
    assert.equal(listRes.json?.success, true);
    assert.deepEqual(listRes.json?.data, sampleItems);
    assert.deepEqual(listRes.json?.pagination, { page: 2, limit: 10, total: 1, pages: 1 });
    assert.deepEqual(capturedFind.sort, { createdAt: -1 });
    assert.equal(capturedFind.skip, 10);
    assert.equal(capturedFind.limit, 10);
    assert.equal(capturedFind.filters.status, "pending");
    assert.equal(capturedFind.filters.source, "visiting_card");

    const patchRes = await invokeApp({
      method: "PATCH",
      url: "/api/v1/demo-requests/6b213e1ff1f5b2027d9bcc99",
      headers: { Authorization: `Bearer ${token}` },
      body: { status: "preview_live" },
    });

    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json?.success, true);
    assert.equal(patchRes.json?.data?.status, "preview_live");

    const notFoundRes = await invokeApp({
      method: "PATCH",
      url: "/api/v1/demo-requests/6b213e1ff1f5b2027d9bcc00",
      headers: { Authorization: `Bearer ${token}` },
      body: { status: "preview_live" },
    });
    assert.equal(notFoundRes.status, 404);
  } finally {
    restoreUser();
    DemoRequest.find = originals.find;
    DemoRequest.countDocuments = originals.countDocuments;
    DemoRequest.findByIdAndUpdate = originals.findByIdAndUpdate;
  }
});

test("GET /api/v1/demo-requests/all and /api/demo-requests/all enforce auth and return all demo requests", async () => {
  for (const path of ["/api/v1/demo-requests/all", "/api/demo-requests/all"]) {
    const unauth = await invokeApp({ method: "GET", url: path });
    assert.equal(unauth.status, 401);
  }

  const restoreNonAdmin = mockUserFindOne({
    _id: "507f1f77bcf86cd799439011",
    email: "user@jervix.com",
    tokenVersion: 0,
    organizationId: "507f1f77bcf86cd799439012",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  try {
    const nonAdminToken = signAccessToken("507f1f77bcf86cd799439011", 0);
    for (const path of ["/api/v1/demo-requests/all", "/api/demo-requests/all"]) {
      const forbidden = await invokeApp({
        method: "GET",
        url: path,
        headers: { Authorization: `Bearer ${nonAdminToken}` },
      });
      assert.equal(forbidden.status, 403);
    }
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

  const sampleItems = [
    {
      _id: "6b213e1ff1f5b2027d9bcc99",
      founderName: "Jane Doe",
      companyName: "Acme Corp",
      businessInfo: "B2B SaaS",
      whatsapp: "+91 9876543210",
      source: "home_page",
      status: "pending",
    },
  ];

  const originalFind = DemoRequest.find;
  const captured = [];
  DemoRequest.find = (filters) => {
    const record = { filters, sort: null };
    captured.push(record);
    return {
      sort(arg) {
        record.sort = arg;
        return this;
      },
      async lean() {
        return sampleItems;
      },
    };
  };

  try {
    const adminToken = signAccessToken("6b213e1ff1f5b2027d9bcc19", 0);
    for (const path of ["/api/v1/demo-requests/all?status=pending", "/api/demo-requests/all"]) {
      const res = await invokeApp({
        method: "GET",
        url: path,
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(res.status, 200);
      assert.equal(res.json?.success, true);
      assert.equal(res.json?.total, 1);
      assert.deepEqual(res.json?.data, sampleItems);
    }
    assert.deepEqual(captured[0].filters, { status: "pending" });
    assert.deepEqual(captured[0].sort, { createdAt: -1 });
    assert.deepEqual(captured[1].filters, {});
  } finally {
    restoreAdmin();
    DemoRequest.find = originalFind;
  }
});

test("buildDemoRequestFilters escapes regex characters and validates status", () => {
  const filters = buildDemoRequestFilters({ search: "Acme+1", status: "pending", source: "home_page" });
  assert.equal(filters.status, "pending");
  assert.equal(filters.source, "home_page");
  assert.equal(filters.$or[1].companyName.test("Acme+1"), true);

  assert.throws(
    () => buildDemoRequestFilters({ status: "invalid_status" }),
    (err) => err.statusCode === 400,
  );
});

test("CORS allows POST with Content-Type application/json from website and localhost:5173", async () => {
  for (const origin of ["https://www.jervix.com", "https://jervix.com", "http://localhost:5173"]) {
    const res = await invokeApp({
      method: "OPTIONS",
      url: "/api/v1/demo-requests",
      headers: {
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Content-Type",
      },
    });
    assert.equal(res.status, 204);
    assert.equal(res.headers["access-control-allow-origin"], origin);
    assert.match(String(res.headers["access-control-allow-methods"] || ""), /POST/);
    assert.match(String(res.headers["access-control-allow-headers"] || ""), /Content-Type/i);
  }
});
