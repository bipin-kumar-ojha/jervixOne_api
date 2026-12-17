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
const {
  default: Partner,
  PARTNERSHIP_TYPES,
  PARTNER_SERVICE_INTERESTS,
  PARTNER_STATUSES,
  PARTNER_SOURCES,
} = await import("../src/models/partner.model.js");
const { buildPartnerFilters } = await import("../src/controllers/partner.controller.js");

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

const validPublicPayload = {
  companyName: "Northbridge Digital",
  websiteUrl: "https://northbridge.example",
  contactName: "Priya Nair",
  role: "Managing Director",
  businessEmail: "priya@northbridge.example",
  whatsapp: "+91 9811199988",
  partnershipType: "White-Label Delivery Partner",
  serviceInterests: ["AI Development", "SaaS Development"],
  notes: "Looking for recurring white-label product delivery.",
  ndaAccepted: true,
};

test("Partner schema defines allowed enums, defaults, and indexes", () => {
  assert.deepEqual(PARTNERSHIP_TYPES, [
    "White-Label Delivery Partner",
    "Referral Partner",
    "Strategic Tech Partner",
  ]);
  assert.deepEqual(PARTNER_SERVICE_INTERESTS, [
    "AI Development",
    "Web Applications",
    "Mobile Applications",
    "SaaS Development",
    "Custom Software",
    "Cloud & Enterprise",
  ]);
  assert.deepEqual(PARTNER_STATUSES, ["pending_review", "approved", "active"]);
  assert.deepEqual(PARTNER_SOURCES, ["public_partners_page", "admin_onboarding"]);

  const doc = new Partner(validPublicPayload);
  assert.equal(doc.validateSync(), undefined);
  assert.equal(doc.status, "pending_review");
  assert.equal(doc.source, "public_partners_page");
  assert.equal(doc.internalNotes, "");
  assert.equal(doc.commissionTerms, "");

  const indexes = Partner.schema.indexes();
  assert.ok(indexes.some(([keys]) => keys.createdAt === -1 && Object.keys(keys).length === 1));
  assert.ok(
    indexes.some(
      ([keys]) => keys.status === 1 && keys.partnershipType === 1 && keys.createdAt === -1,
    ),
  );
});

test("POST /api/v1/partners validates required fields and NDA acceptance", async () => {
  const unacceptedNda = await invokeApp({
    method: "POST",
    url: "/api/v1/partners",
    body: { ...validPublicPayload, ndaAccepted: false },
  });
  assert.equal(unacceptedNda.status, 400);
  assert.match(unacceptedNda.json?.message || "", /NDA/i);

  const emptyInterests = await invokeApp({
    method: "POST",
    url: "/api/v1/partners",
    body: { ...validPublicPayload, serviceInterests: [] },
  });
  assert.equal(emptyInterests.status, 400);

  const badUrl = await invokeApp({
    method: "POST",
    url: "/api/v1/partners",
    body: { ...validPublicPayload, websiteUrl: "not-a-url" },
  });
  assert.equal(badUrl.status, 400);

  const badType = await invokeApp({
    method: "POST",
    url: "/api/v1/partners",
    body: { ...validPublicPayload, partnershipType: "Reseller" },
  });
  assert.equal(badType.status, 400);
});

test("POST /api/v1/partners forces pending_review and public_partners_page server-side", async () => {
  const createdPayloads = [];
  const originalCreate = Partner.create;
  Partner.create = async (payload) => {
    createdPayloads.push(payload);
    return {
      _id: "665200000000000000000001",
      ...payload,
      createdAt: "2026-12-17T14:00:00.000Z",
      updatedAt: "2026-12-17T14:00:00.000Z",
    };
  };

  try {
    for (const path of ["/api/v1/partners", "/api/partners"]) {
      const res = await invokeApp({
        method: "POST",
        url: path,
        body: {
          ...validPublicPayload,
          status: "active",
          source: "admin_onboarding",
          internalNotes: "Injected",
          commissionTerms: "99%",
        },
      });

      assert.equal(res.status, 201, `Expected 201 for ${path}`);
      assert.equal(res.json?.success, true);
      assert.equal(
        res.json?.message,
        "Partnership application saved with pending_review status.",
      );
      assert.equal(res.json?.data?.status, "pending_review");
      assert.equal(res.json?.data?.source, "public_partners_page");
      assert.equal(res.json?.data?.internalNotes, "");
      assert.equal(res.json?.data?.commissionTerms, "");
    }

    assert.equal(createdPayloads.length, 2);
  } finally {
    Partner.create = originalCreate;
  }
});

test("Protected partner routes enforce 401 and 403 for non-admin users", async () => {
  assert.equal((await invokeApp({ method: "GET", url: "/api/v1/partners" })).status, 401);
  assert.equal((await invokeApp({ method: "GET", url: "/api/v1/partners/all" })).status, 401);
  assert.equal((await invokeApp({ method: "GET", url: "/api/partners/all" })).status, 401);
  assert.equal((await invokeApp({ method: "POST", url: "/api/v1/partners/admin", body: validPublicPayload })).status, 401);
  assert.equal((await invokeApp({ method: "PATCH", url: "/api/v1/partners/665200000000000000000001", body: { status: "active" } })).status, 401);

  const restoreNonAdmin = mockUserFindOne({
    _id: "507f1f77bcf86cd799439011",
    email: "user@jervix.com",
    tokenVersion: 0,
    organizationId: "507f1f77bcf86cd799439012",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  try {
    const token = signAccessToken("507f1f77bcf86cd799439011", 0);
    const headers = { Authorization: `Bearer ${token}` };

    assert.equal((await invokeApp({ method: "GET", url: "/api/v1/partners", headers })).status, 403);
    assert.equal((await invokeApp({ method: "GET", url: "/api/v1/partners/all", headers })).status, 403);
    assert.equal((await invokeApp({ method: "GET", url: "/api/partners/all", headers })).status, 403);
    assert.equal((await invokeApp({ method: "POST", url: "/api/v1/partners/admin", headers, body: validPublicPayload })).status, 403);
    assert.equal((await invokeApp({ method: "PATCH", url: "/api/v1/partners/665200000000000000000001", headers, body: { status: "active" } })).status, 403);
  } finally {
    restoreNonAdmin();
  }
});

test("Admin partner routes (POST /admin, GET /, PATCH /:id) work for admin@jervix.com", async () => {
  const restoreAdmin = mockUserFindOne({
    _id: "6b213e1ff1f5b2027d9bcc19",
    email: "admin@jervix.com",
    tokenVersion: 0,
    organizationId: "6a5bad78359063372d85414c",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  const samplePartner = {
    _id: "665200000000000000000002",
    companyName: "Apex Digital Studio",
    websiteUrl: "https://apexdigital.example",
    contactName: "Siddharth Rao",
    role: "Founder & Managing Partner",
    businessEmail: "siddharth@apexdigital.example",
    whatsapp: "+91 98XXXXXXXX",
    partnershipType: "White-Label Delivery Partner",
    serviceInterests: ["AI Development", "Web Applications"],
    notes: "Pilot SaaS dashboard client starting next sprint.",
    ndaAccepted: true,
    status: "approved",
    commissionTerms: "20% white-label partner margin",
    internalNotes: "Mutual NDA countersigned; priority delivery SLA approved.",
    source: "admin_onboarding",
  };

  const originals = {
    create: Partner.create,
    find: Partner.find,
    findByIdAndUpdate: Partner.findByIdAndUpdate,
  };

  let createdPayload;
  let capturedQuery;
  Partner.create = async (payload) => {
    createdPayload = payload;
    return { _id: "665200000000000000000002", ...payload };
  };
  Partner.find = (filters) => {
    capturedQuery = { filters, sort: null };
    return {
      sort(arg) {
        capturedQuery.sort = arg;
        return this;
      },
      async lean() {
        return [samplePartner];
      },
    };
  };
  Partner.findByIdAndUpdate = async (id, updates) =>
    id === "665200000000000000000002" ? { ...samplePartner, ...updates } : null;

  try {
    const token = signAccessToken("6b213e1ff1f5b2027d9bcc19", 0);
    const headers = { Authorization: `Bearer ${token}` };

    const onboardRes = await invokeApp({
      method: "POST",
      url: "/api/v1/partners/admin",
      headers,
      body: {
        companyName: "Apex Digital Studio",
        websiteUrl: "https://apexdigital.example",
        contactName: "Siddharth Rao",
        role: "Founder & Managing Partner",
        businessEmail: "siddharth@apexdigital.example",
        whatsapp: "+91 98XXXXXXXX",
        partnershipType: "White-Label Delivery Partner",
        serviceInterests: ["AI Development", "Web Applications"],
        notes: "Pilot SaaS dashboard client starting next sprint.",
        ndaAccepted: true,
        status: "approved",
        commissionTerms: "20% white-label partner margin",
        internalNotes: "Mutual NDA countersigned; priority delivery SLA approved.",
        source: "admin_onboarding",
      },
    });
    assert.equal(onboardRes.status, 201);
    assert.equal(onboardRes.json?.success, true);
    assert.equal(createdPayload.status, "approved");
    assert.equal(createdPayload.source, "admin_onboarding");
    assert.equal(onboardRes.json?.data?.commissionTerms, "20% white-label partner margin");

    const listRes = await invokeApp({
      method: "GET",
      url: "/api/v1/partners?status=approved&partnershipType=White-Label%20Delivery%20Partner&search=Apex",
      headers,
    });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json?.success, true);
    assert.equal(listRes.json?.total, 1);
    assert.deepEqual(listRes.json?.data, [samplePartner]);
    assert.deepEqual(capturedQuery.sort, { createdAt: -1 });
    assert.equal(capturedQuery.filters.status, "approved");
    assert.equal(capturedQuery.filters.partnershipType, "White-Label Delivery Partner");

    for (const allPath of ["/api/v1/partners/all", "/api/partners/all?status=approved"]) {
      const allRes = await invokeApp({
        method: "GET",
        url: allPath,
        headers,
      });
      assert.equal(allRes.status, 200, `Expected 200 for ${allPath}`);
      assert.equal(allRes.json?.success, true);
      assert.equal(allRes.json?.total, 1);
      assert.deepEqual(allRes.json?.data, [samplePartner]);
    }

    const patchRes = await invokeApp({
      method: "PATCH",
      url: "/api/v1/partners/665200000000000000000002",
      headers,
      body: {
        status: "active",
        commissionTerms: "15% referral commission on billed milestones",
        internalNotes: "Pilot project kicked off.",
      },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json?.success, true);
    assert.equal(patchRes.json?.data?.status, "active");
    assert.equal(
      patchRes.json?.data?.commissionTerms,
      "15% referral commission on billed milestones",
    );

    const emptyPatch = await invokeApp({
      method: "PATCH",
      url: "/api/v1/partners/665200000000000000000002",
      headers,
      body: {},
    });
    assert.equal(emptyPatch.status, 400);

    const notFoundPatch = await invokeApp({
      method: "PATCH",
      url: "/api/v1/partners/665200000000000000000099",
      headers,
      body: { status: "active" },
    });
    assert.equal(notFoundPatch.status, 404);
  } finally {
    restoreAdmin();
    Partner.create = originals.create;
    Partner.find = originals.find;
    Partner.findByIdAndUpdate = originals.findByIdAndUpdate;
  }
});

test("buildPartnerFilters handles search and rejects invalid enums", () => {
  const filters = buildPartnerFilters({
    status: "active",
    partnershipType: "Referral Partner",
    search: "North+Bridge",
  });
  assert.equal(filters.status, "active");
  assert.equal(filters.partnershipType, "Referral Partner");
  assert.equal(filters.$or[0].companyName.test("North+Bridge"), true);

  assert.throws(
    () => buildPartnerFilters({ status: "rejected" }),
    (err) => err.statusCode === 400,
  );
});
