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
const { default: ProductLead } = await import("../src/models/productLead.model.js");
const { default: CandidateLead } = await import("../src/models/candidateLead.model.js");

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

const invokeApp = ({ method = "POST", url = "/", headers = {}, body } = {}) =>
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

test("POST /api/website-leads accepts arbitrary frontend options for product and career leads", async () => {
  const originalProductCreate = ProductLead.create;
  const originalCandidateCreate = CandidateLead.create;
  const originalFetch = globalThis.fetch;
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevSmtpHost = process.env.SMTP_HOST;
  const prevMailHost = process.env.MAIL_HOST;

  delete process.env.BREVO_API_KEY;
  delete process.env.SMTP_HOST;
  delete process.env.MAIL_HOST;

  let savedProduct = null;
  let savedCandidate = null;
  ProductLead.create = async (payload) => {
    savedProduct = payload;
    return payload;
  };
  CandidateLead.create = async (payload) => {
    savedCandidate = payload;
    return payload;
  };

  try {
    const productRes = await invokeApp({
      url: "/api/website-leads",
      body: {
        leadType: "product",
        productName: "Jervix One",
        enquiryType: "Enterprise Custom Deployment",
        organizationName: "Acme Corp",
        organizationSize: "1000+ employees",
        name: "Jane Doe",
        email: "jane@acme.com",
        phone: "+91 9876543210",
        serviceInterest: "Jervix One - Enterprise Custom Deployment",
        projectBrief: "Need custom onboarding for 1000+ employees.",
      },
    });

    assert.equal(productRes.status, 201);
    assert.equal(savedProduct.enquiryType, "Enterprise Custom Deployment");
    assert.equal(savedProduct.organizationSize, "1000+ employees");

    const fallbackEnquiryRes = await invokeApp({
      url: "/api/website-leads",
      body: {
        leadType: "product",
        productName: "Jervix CRM",
        organizationName: "Beta LLC",
        name: "John",
        email: "john@beta.com",
        phone: "9876543210",
        serviceInterest: "Book Live Walkthrough",
        projectBrief: "Looking for a walkthrough.",
      },
    });

    assert.equal(fallbackEnquiryRes.status, 201);
    assert.equal(savedProduct.enquiryType, "Book Live Walkthrough");

    const careerRes = await invokeApp({
      url: "/api/website-leads",
      body: {
        leadType: "career",
        name: "Asha",
        email: "asha@example.com",
        phone: "9876543211",
        serviceInterest: "Senior AI Engineer",
        projectBrief: "Interested in AI role.",
      },
    });

    assert.equal(careerRes.status, 201);
    assert.equal(savedCandidate.role, "Senior AI Engineer");
  } finally {
    ProductLead.create = originalProductCreate;
    CandidateLead.create = originalCandidateCreate;
    globalThis.fetch = originalFetch;
    if (prevBrevoKey !== undefined) process.env.BREVO_API_KEY = prevBrevoKey;
    if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
    if (prevMailHost !== undefined) process.env.MAIL_HOST = prevMailHost;
  }
});

test("Product enquiry GET, PATCH, and DELETE endpoints enforce auth and return ProductLead records", async () => {
  for (const path of [
    "/api/website-leads/products",
    "/api/website-leads/products/all",
    "/api/website-leads/product-leads",
    "/api/v1/product-leads",
    "/api/product-leads",
    "/api/product-leads/all",
  ]) {
    const unauth = await invokeApp({ method: "GET", url: path });
    assert.equal(unauth.status, 401, `Expected 401 for ${path}`);
  }

  const restoreUser = mockUserFindOne({
    _id: "6b213e1ff1f5b2027d9bcc19",
    email: "admin@jervix.com",
    tokenVersion: 0,
    organizationId: "6a5bad78359063372d85414c",
    role: { name: "Super Admin", permissions: [], isSystem: true },
  });

  const sampleProductLeads = [
    {
      _id: "665200000000000000000301",
      productName: "Jervix One",
      enquiryType: "Enterprise Custom Deployment",
      organizationName: "Acme Corp",
      name: "Jane Doe",
      email: "jane@acme.com",
      phone: "+91 9876543210",
      status: "new",
    },
  ];

  const originals = {
    find: ProductLead.find,
    countDocuments: ProductLead.countDocuments,
    findByIdAndUpdate: ProductLead.findByIdAndUpdate,
    findByIdAndDelete: ProductLead.findByIdAndDelete,
  };

  let capturedFilters = [];
  ProductLead.find = (filters) => {
    capturedFilters.push(filters);
    return {
      sort() { return this; },
      skip() { return this; },
      limit() { return this; },
      async lean() { return sampleProductLeads; },
    };
  };
  ProductLead.countDocuments = async () => sampleProductLeads.length;
  ProductLead.findByIdAndUpdate = async (id, updates) =>
    id === "665200000000000000000301" ? { ...sampleProductLeads[0], ...updates } : null;
  ProductLead.findByIdAndDelete = async (id) =>
    id === "665200000000000000000301" ? sampleProductLeads[0] : null;

  try {
    const token = signAccessToken("6b213e1ff1f5b2027d9bcc19", 0);
    const headers = { Authorization: `Bearer ${token}` };

    for (const path of [
      "/api/website-leads?leadType=product&status=new&search=Acme",
      "/api/website-leads/products?status=new",
      "/api/website-leads/product-leads",
      "/api/v1/product-leads",
      "/api/product-leads",
    ]) {
      const res = await invokeApp({ method: "GET", url: path, headers });
      assert.equal(res.status, 200, `Expected 200 for ${path}`);
      assert.equal(res.json?.success, true);
      assert.equal(res.json?.total, 1);
      assert.deepEqual(res.json?.data, sampleProductLeads);
      assert.equal(res.json?.pagination?.total, 1);
    }

    for (const allPath of [
      "/api/website-leads/products/all",
      "/api/website-leads/product-leads/all",
      "/api/v1/product-leads/all",
      "/api/product-leads/all",
    ]) {
      const res = await invokeApp({ method: "GET", url: allPath, headers });
      assert.equal(res.status, 200, `Expected 200 for ${allPath}`);
      assert.equal(res.json?.success, true);
      assert.equal(res.json?.total, 1);
      assert.deepEqual(res.json?.data, sampleProductLeads);
    }

    assert.equal(capturedFilters[0].status, "new");
    assert.ok(capturedFilters[0].$or.some((clause) => clause.organizationName?.test("Acme")));

    const patchRes = await invokeApp({
      method: "PATCH",
      url: "/api/product-leads/665200000000000000000301",
      headers,
      body: { status: "contacted" },
    });
    assert.equal(patchRes.status, 200);
    assert.equal(patchRes.json?.data?.status, "contacted");

    const delRes = await invokeApp({
      method: "DELETE",
      url: "/api/website-leads/products/665200000000000000000301",
      headers,
    });
    assert.equal(delRes.status, 200);
    assert.equal(delRes.json?.success, true);
  } finally {
    restoreUser();
    ProductLead.find = originals.find;
    ProductLead.countDocuments = originals.countDocuments;
    ProductLead.findByIdAndUpdate = originals.findByIdAndUpdate;
    ProductLead.findByIdAndDelete = originals.findByIdAndDelete;
  }
});
