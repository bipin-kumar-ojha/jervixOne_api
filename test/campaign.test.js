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
process.env.BREVO_API_KEY ||= "xkeysib-test-key";
process.env.MAIL_FROM ||= "Jervix <info@jervix.com>";

const { default: app } = await import("../src/app.js");
const { env } = await import("../src/config/env.js");
const { User } = await import("../src/models/user.model.js");
const { default: WebsiteLead } = await import("../src/models/websiteLead.model.js");
const { default: Partner } = await import("../src/models/partner.model.js");
const { default: EmailTemplate } = await import("../src/models/emailTemplate.model.js");
const { default: EmailCampaign, CAMPAIGN_STATUSES, CAMPAIGN_RECIPIENT_STATUSES } = await import(
  "../src/models/emailCampaign.model.js"
);
const { applyMergeTags } = await import("../src/controllers/campaign.controller.js");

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

const adminUserRecord = {
  _id: "6b213e1ff1f5b2027d9bcc19",
  email: "admin@jervix.com",
  tokenVersion: 0,
  organizationId: "6a5bad78359063372d85414c",
  role: { name: "Super Admin", permissions: [], isSystem: true },
};

test("EmailTemplate and EmailCampaign schemas define required fields, enums, defaults, and indexes", () => {
  const tpl = new EmailTemplate({
    name: "  Welcome Promo  ",
    subject: "  Hello {{name}}  ",
    htmlContent: "<p>Hi {{name}}</p>",
  });
  assert.equal(tpl.validateSync(), undefined);
  assert.equal(tpl.isDefault, false);
  assert.equal(tpl.createdBy, null);

  assert.deepEqual(CAMPAIGN_STATUSES, ["Draft", "Sending", "Completed"]);
  assert.deepEqual(CAMPAIGN_RECIPIENT_STATUSES, ["Sent", "Failed", "Queued"]);

  const campaign = new EmailCampaign({
    campaignTitle: "  Year-End Promo ",
    subject: "Free Website",
    htmlContent: "<p>Hello</p>",
    recipients: [{ email: "USER@EXAMPLE.COM", name: "User", businessName: "Acme" }],
  });
  assert.equal(campaign.validateSync(), undefined);
  assert.equal(campaign.senderName, "Jervix Technologies");
  assert.equal(campaign.senderEmail, "info@jervix.com");
  assert.equal(campaign.status, "Sending");
  assert.equal(campaign.recipients[0].email, "user@example.com");
  assert.equal(campaign.recipients[0].status, "Queued");

  const campaignIndexes = EmailCampaign.schema.indexes();
  assert.ok(campaignIndexes.some(([keys]) => keys.createdAt === -1));
});

test("applyMergeTags replaces tags case-insensitively with defaults and optional HTML escaping", () => {
  const merged = applyMergeTags(
    "Hello {{ NAME }} from {{business_name}} & {{ Business_Name }}",
    { name: "Priya", businessName: "Northbridge" },
  );
  assert.equal(merged, "Hello Priya from Northbridge & Northbridge");

  const fallback = applyMergeTags("Hi {{name}} at {{business_name}}", {});
  assert.equal(fallback, "Hi Partner at Your Business");

  const escaped = applyMergeTags(
    "<p>Hi {{name}} - {{business_name}}</p>",
    { name: "<script>", businessName: "A & B" },
    { escapeHtmlValues: true },
  );
  assert.equal(escaped, "<p>Hi &lt;script&gt; - A &amp; B</p>");
});

test("Campaign endpoints enforce 401 unauthenticated and 403 non-admin access", async () => {
  const endpoints = [
    { method: "GET", url: "/api/v1/campaigns/leads" },
    { method: "GET", url: "/api/v1/campaigns/templates" },
    { method: "POST", url: "/api/v1/campaigns/templates", body: { name: "T", subject: "S", htmlContent: "<p>H</p>" } },
    { method: "DELETE", url: "/api/v1/campaigns/templates/6b213e1ff1f5b2027d9bcc99" },
    { method: "POST", url: "/api/v1/campaigns/test", body: { testEmail: "a@b.com", subject: "S", htmlContent: "<p>H</p>" } },
    { method: "POST", url: "/api/v1/campaigns/send", body: { campaignTitle: "C", subject: "S", htmlContent: "<p>H</p>", recipients: [{ email: "a@b.com" }] } },
    { method: "GET", url: "/api/v1/campaigns/history" },
    { method: "GET", url: "/api/campaigns/history/6b213e1ff1f5b2027d9bcc99" },
  ];

  for (const ep of endpoints) {
    const res = await invokeApp(ep);
    assert.equal(res.status, 401, `Expected 401 for ${ep.method} ${ep.url}`);
  }

  const restoreNonAdmin = mockUserFindOne({
    ...adminUserRecord,
    _id: "507f1f77bcf86cd799439011",
    email: "user@jervix.com",
  });

  try {
    const token = signAccessToken("507f1f77bcf86cd799439011", 0);
    for (const ep of endpoints) {
      const res = await invokeApp({
        ...ep,
        headers: { Authorization: `Bearer ${token}` },
      });
      assert.equal(res.status, 403, `Expected 403 for ${ep.method} ${ep.url}`);
    }
  } finally {
    restoreNonAdmin();
  }
});

test("GET /api/v1/campaigns/leads aggregates and deduplicates WebsiteLead and Partner newest-first", async () => {
  const restoreAdmin = mockUserFindOne(adminUserRecord);
  const originalLeadFind = WebsiteLead.find;
  const originalPartnerFind = Partner.find;

  WebsiteLead.find = () => ({
    select() { return this; },
    sort() { return this; },
    async lean() {
      return [
        {
          _id: "665200000000000000000010",
          name: "Old Lead",
          email: "shared@acme.com",
          organizationName: "Acme Old",
          createdAt: "2026-12-01T10:00:00.000Z",
        },
        {
          _id: "665200000000000000000011",
          name: "Neha Singh",
          email: "neha@delta.io",
          organizationName: "Delta Corp",
          createdAt: "2026-12-18T10:00:00.000Z",
        },
      ];
    },
  });

  Partner.find = () => ({
    select() { return this; },
    sort() { return this; },
    async lean() {
      return [
        {
          _id: "665200000000000000000020",
          contactName: "Priya Nair",
          businessEmail: "SHARED@ACME.COM",
          companyName: "Northbridge Digital",
          source: "public_partners_page",
          createdAt: "2026-12-19T12:00:00.000Z",
        },
      ];
    },
  });

  try {
    const token = signAccessToken(adminUserRecord._id, 0);
    const res = await invokeApp({
      method: "GET",
      url: "/api/v1/campaigns/leads",
      headers: { Authorization: `Bearer ${token}` },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json?.success, true);
    assert.equal(res.json?.data?.length, 2);
    assert.deepEqual(res.json.data[0], {
      id: "665200000000000000000020",
      _id: "665200000000000000000020",
      name: "Priya Nair",
      email: "shared@acme.com",
      businessName: "Northbridge Digital",
      source: "public_partners_page",
    });
    assert.equal(res.json.data[1].email, "neha@delta.io");
    assert.equal(res.json.data[1].source, "website_lead");
  } finally {
    restoreAdmin();
    WebsiteLead.find = originalLeadFind;
    Partner.find = originalPartnerFind;
  }
});

test("GET/POST/DELETE /api/v1/campaigns/templates handle seeding, creation, and default protection", async () => {
  const restoreAdmin = mockUserFindOne(adminUserRecord);
  const originals = {
    countDocuments: EmailTemplate.countDocuments,
    create: EmailTemplate.create,
    find: EmailTemplate.find,
    findById: EmailTemplate.findById,
    findByIdAndDelete: EmailTemplate.findByIdAndDelete,
  };

  let seededDoc = null;
  let capturedSort = null;

  EmailTemplate.countDocuments = async () => 0;
  EmailTemplate.create = async (payload) => {
    const created = {
      _id: payload.isDefault ? "665200000000000000000101" : "665200000000000000000102",
      ...payload,
    };
    if (payload.isDefault) seededDoc = created;
    return created;
  };
  EmailTemplate.find = () => ({
    sort(arg) {
      capturedSort = arg;
      return this;
    },
    async lean() {
      return seededDoc ? [seededDoc] : [];
    },
  });
  EmailTemplate.findById = async (id) => {
    if (id === "665200000000000000000101") return { _id: id, isDefault: true };
    if (id === "665200000000000000000102") return { _id: id, isDefault: false };
    return null;
  };
  let deletedId = null;
  EmailTemplate.findByIdAndDelete = async (id) => {
    deletedId = id;
    return { _id: id };
  };

  try {
    const token = signAccessToken(adminUserRecord._id, 0);
    const headers = { Authorization: `Bearer ${token}` };

    const getRes = await invokeApp({ method: "GET", url: "/api/v1/campaigns/templates", headers });
    assert.equal(getRes.status, 200);
    assert.equal(getRes.json?.success, true);
    assert.equal(getRes.json?.data?.length, 1);
    assert.equal(
      getRes.json.data[0].name,
      "Free Single-Page Website – Valid till 31st Dec 2026",
    );
    assert.equal(getRes.json.data[0].isDefault, true);
    assert.match(getRes.json.data[0].htmlContent, /\{\{name\}\}/);
    assert.match(getRes.json.data[0].htmlContent, /\{\{business_name\}\}/);
    assert.deepEqual(capturedSort, { isDefault: -1, updatedAt: -1 });

    const invalidCreate = await invokeApp({
      method: "POST",
      url: "/api/v1/campaigns/templates",
      headers,
      body: { name: "", subject: "Sub", htmlContent: "<p>Hi</p>" },
    });
    assert.equal(invalidCreate.status, 400);

    const createRes = await invokeApp({
      method: "POST",
      url: "/api/v1/campaigns/templates",
      headers,
      body: { name: "Q1 Follow-up", subject: "Hi {{name}}", htmlContent: "<p>Hello {{business_name}}</p>" },
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.json?.success, true);
    assert.equal(createRes.json?.message, "Template saved successfully.");
    assert.equal(createRes.json?.data?.createdBy, adminUserRecord._id);

    const delDefault = await invokeApp({
      method: "DELETE",
      url: "/api/v1/campaigns/templates/665200000000000000000101",
      headers,
    });
    assert.equal(delDefault.status, 400);
    assert.equal(delDefault.json?.message, "Default template cannot be deleted");

    const delMissing = await invokeApp({
      method: "DELETE",
      url: "/api/v1/campaigns/templates/665200000000000000000999",
      headers,
    });
    assert.equal(delMissing.status, 404);

    const delOk = await invokeApp({
      method: "DELETE",
      url: "/api/v1/campaigns/templates/665200000000000000000102",
      headers,
    });
    assert.equal(delOk.status, 200);
    assert.equal(delOk.json?.message, "Template deleted.");
    assert.equal(deletedId, "665200000000000000000102");
  } finally {
    restoreAdmin();
    EmailTemplate.countDocuments = originals.countDocuments;
    EmailTemplate.create = originals.create;
    EmailTemplate.find = originals.find;
    EmailTemplate.findById = originals.findById;
    EmailTemplate.findByIdAndDelete = originals.findByIdAndDelete;
  }
});

test("POST /api/v1/campaigns/test merges sample tags and sends test email via Brevo API", async () => {
  const restoreAdmin = mockUserFindOne(adminUserRecord);
  const originalFetch = globalThis.fetch;
  const prevBrevoKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = "xkeysib-test-key";
  const sentRequests = [];
  globalThis.fetch = async (url, options) => {
    sentRequests.push({
      url,
      headers: options.headers,
      body: JSON.parse(options.body),
    });
    return new Response(JSON.stringify({ messageId: "<brevo-1>" }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const token = signAccessToken(adminUserRecord._id, 0);
    const res = await invokeApp({
      method: "POST",
      url: "/api/v1/campaigns/test",
      headers: { Authorization: `Bearer ${token}` },
      body: {
        testEmail: "tester@jervix.com",
        senderName: "Bipin",
        senderEmail: "bipin@jervix.com",
        subject: "Promo for {{name}} ({{business_name}})",
        htmlContent: "<p>Hello {{ name }}, welcome to {{ business_name }}</p>",
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json?.success, true);
    assert.equal(res.json?.message, "Test email sent successfully to tester@jervix.com");
    assert.equal(sentRequests.length, 1);
    assert.equal(sentRequests[0].url, "https://api.brevo.com/v3/smtp/email");
    assert.equal(sentRequests[0].headers["api-key"], "xkeysib-test-key");
    assert.deepEqual(sentRequests[0].body.to, [{ email: "tester@jervix.com" }]);
    assert.deepEqual(sentRequests[0].body.sender, { email: "bipin@jervix.com", name: "Bipin" });
    assert.equal(sentRequests[0].body.subject, "Promo for Rohan Verma (FinScale Labs)");
    assert.equal(sentRequests[0].body.htmlContent, "<p>Hello Rohan Verma, welcome to FinScale Labs</p>");
  } finally {
    restoreAdmin();
    globalThis.fetch = originalFetch;
    if (prevBrevoKey !== undefined) process.env.BREVO_API_KEY = prevBrevoKey;
  }
});

test("POST /api/v1/campaigns/test falls back to MAIL_FROM on Brevo 400 and surfaces combined transport error on failure", async () => {
  const restoreAdmin = mockUserFindOne(adminUserRecord);
  const originalFetch = globalThis.fetch;
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevMailFrom = process.env.MAIL_FROM;
  const prevSmtpHost = process.env.SMTP_HOST;
  const prevMailHost = process.env.MAIL_HOST;
  process.env.BREVO_API_KEY = "xkeysib-test-key";
  process.env.MAIL_FROM = "info@jervix.com";

  const attempts = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    attempts.push(body);
    if (attempts.length === 1) {
      return new Response(JSON.stringify({ message: "Sender not verified" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ messageId: "<brevo-2>" }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  };

  try {
    const token = signAccessToken(adminUserRecord._id, 0);
    const retryRes = await invokeApp({
      method: "POST",
      url: "/api/v1/campaigns/test",
      headers: { Authorization: `Bearer ${token}` },
      body: {
        testEmail: "tester@jervix.com",
        senderName: "Marketing",
        senderEmail: "unverified@jervix.com",
        subject: "Promo",
        htmlContent: "<p>Hi</p>",
      },
    });
    assert.equal(retryRes.status, 200);
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1].sender, { email: "info@jervix.com", name: "Marketing" });

    delete process.env.SMTP_HOST;
    delete process.env.MAIL_HOST;
    globalThis.fetch = async () =>
      new Response(JSON.stringify({ message: "Key not found" }), {
        status: 401,
        headers: { "content-type": "application/json" },
      });

    const failRes = await invokeApp({
      method: "POST",
      url: "/api/v1/campaigns/test",
      headers: { Authorization: `Bearer ${token}` },
      body: {
        testEmail: "tester@jervix.com",
        subject: "Promo",
        htmlContent: "<p>Hi</p>",
      },
    });
    assert.equal(failRes.status, 502);
    assert.match(failRes.json?.message || "", /Key not found/);
  } finally {
    restoreAdmin();
    globalThis.fetch = originalFetch;
    if (prevBrevoKey !== undefined) process.env.BREVO_API_KEY = prevBrevoKey;
    process.env.MAIL_FROM = prevMailFrom;
    if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
    if (prevMailHost !== undefined) process.env.MAIL_HOST = prevMailHost;
  }
});

test("POST /api/v1/campaigns/send dispatches batch, isolates per-recipient failure, and handles >10kb payload", async () => {
  const restoreAdmin = mockUserFindOne(adminUserRecord);
  const originalFetch = globalThis.fetch;
  const originalCreate = EmailCampaign.create;
  const originalFindByIdAndUpdate = EmailCampaign.findByIdAndUpdate;
  const prevBrevoKey = process.env.BREVO_API_KEY;
  const prevSmtpHost = process.env.SMTP_HOST;
  const prevMailHost = process.env.MAIL_HOST;
  process.env.BREVO_API_KEY = "xkeysib-test-key";
  delete process.env.SMTP_HOST;
  delete process.env.MAIL_HOST;

  const sentMessages = [];
  globalThis.fetch = async (url, options) => {
    const body = JSON.parse(options.body);
    sentMessages.push(body);
    if (body.to[0].email === "fail@acme.com") {
      return new Response(JSON.stringify({ message: "Mailbox unavailable" }), {
        status: 400,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify({ messageId: "<brevo-ok>" }), {
      status: 201,
      headers: { "content-type": "application/json" },
    });
  };

  let createdInitial = null;
  let updatedFinal = null;
  EmailCampaign.create = async (payload) => {
    createdInitial = payload;
    return { _id: "665200000000000000000201", ...payload };
  };
  EmailCampaign.findByIdAndUpdate = async (id, update) => {
    updatedFinal = { _id: id, ...createdInitial, ...update };
    return updatedFinal;
  };

  try {
    const token = signAccessToken(adminUserRecord._id, 0);
    const padding = "<!-- " + "x".repeat(12000) + " -->";
    const res = await invokeApp({
      method: "POST",
      url: "/api/campaigns/send",
      headers: { Authorization: `Bearer ${token}` },
      body: {
        campaignTitle: "December Promo",
        subject: "Hi {{name}} at {{business_name}}",
        htmlContent: `<p>Offer for {{name}} (${padding})</p>`,
        recipients: [
          { name: "Alice", email: "alice@acme.com", businessName: "Alice Co" },
          { name: "", email: "fail@acme.com", businessName: "" },
          { name: "Duplicate", email: "ALICE@ACME.COM", businessName: "Dup" },
          { name: "Bad", email: "not-an-email" },
        ],
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json?.success, true);
    assert.equal(res.json?.message, "Campaign dispatched.");
    assert.equal(createdInitial.status, "Sending");
    assert.equal(createdInitial.total, 2);
    assert.equal(sentMessages.length, 2);
    assert.equal(res.json?.data?.status, "Completed");
    assert.equal(res.json?.data?.sent, 1);
    assert.equal(res.json?.data?.failed, 1);
    assert.deepEqual(res.json?.data?.recipients[0], {
      name: "Alice",
      email: "alice@acme.com",
      businessName: "Alice Co",
      status: "Sent",
      detail: "Delivered",
    });
    assert.deepEqual(res.json?.data?.recipients[1], {
      name: "",
      email: "fail@acme.com",
      businessName: "",
      status: "Failed",
      detail: "Email delivery failed — Brevo: Mailbox unavailable",
    });
  } finally {
    restoreAdmin();
    globalThis.fetch = originalFetch;
    EmailCampaign.create = originalCreate;
    EmailCampaign.findByIdAndUpdate = originalFindByIdAndUpdate;
    if (prevBrevoKey !== undefined) process.env.BREVO_API_KEY = prevBrevoKey;
    if (prevSmtpHost !== undefined) process.env.SMTP_HOST = prevSmtpHost;
    if (prevMailHost !== undefined) process.env.MAIL_HOST = prevMailHost;
  }
});

test("GET /api/v1/campaigns/history and /history/:id return campaign logs and 404 when missing", async () => {
  const restoreAdmin = mockUserFindOne(adminUserRecord);
  const originalFind = EmailCampaign.find;
  const originalFindById = EmailCampaign.findById;

  const sampleCampaign = {
    _id: "665200000000000000000201",
    campaignTitle: "December Promo",
    total: 2,
    sent: 2,
    failed: 0,
    status: "Completed",
  };

  let capturedSort = null;
  EmailCampaign.find = () => ({
    sort(arg) {
      capturedSort = arg;
      return this;
    },
    async lean() {
      return [sampleCampaign];
    },
  });
  EmailCampaign.findById = (id) => ({
    async lean() {
      return id === "665200000000000000000201" ? sampleCampaign : null;
    },
  });

  try {
    const token = signAccessToken(adminUserRecord._id, 0);
    const headers = { Authorization: `Bearer ${token}` };

    const listRes = await invokeApp({ method: "GET", url: "/api/v1/campaigns/history", headers });
    assert.equal(listRes.status, 200);
    assert.equal(listRes.json?.success, true);
    assert.deepEqual(listRes.json?.data, [sampleCampaign]);
    assert.deepEqual(capturedSort, { createdAt: -1 });

    const oneRes = await invokeApp({
      method: "GET",
      url: "/api/v1/campaigns/history/665200000000000000000201",
      headers,
    });
    assert.equal(oneRes.status, 200);
    assert.deepEqual(oneRes.json?.data, sampleCampaign);

    const missingRes = await invokeApp({
      method: "GET",
      url: "/api/v1/campaigns/history/665200000000000000000999",
      headers,
    });
    assert.equal(missingRes.status, 404);
  } finally {
    restoreAdmin();
    EmailCampaign.find = originalFind;
    EmailCampaign.findById = originalFindById;
  }
});
