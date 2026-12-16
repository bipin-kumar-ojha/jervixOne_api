import assert from "node:assert/strict";
import http from "node:http";
import { PassThrough } from "node:stream";
import test from "node:test";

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
const { User } = await import("../src/models/user.model.js");
const { Role } = await import("../src/models/role.model.js");
const { default: Organization } = await import("../src/models/organization.model.js");
const { OrganizationSubscription } = await import("../src/models/internal/organizationSubscription.model.js");
const { SubscriptionPlan } = await import("../src/models/internal/subscriptionPlan.model.js");
const { AuditLog } = await import("../src/models/auditLog.model.js");
const { isValidMobileNumber, normalizeMobileNumber } = await import("../src/utils/mobile.util.js");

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

test("mobile utility validates and normalizes allowed formats", () => {
  assert.equal(isValidMobileNumber("+91 9876543210"), true);
  assert.equal(isValidMobileNumber(" (987) 654-3210 "), true);
  assert.equal(isValidMobileNumber("+1 (555) 123-4567"), true);
  assert.equal(isValidMobileNumber("1234567"), true);
  assert.equal(isValidMobileNumber("123456789012345"), true);

  assert.equal(normalizeMobileNumber(" +91 (987) 654-3210 "), "+919876543210");

  assert.equal(isValidMobileNumber(""), false);
  assert.equal(isValidMobileNumber("   "), false);
  assert.equal(isValidMobileNumber("123456"), false);
  assert.equal(isValidMobileNumber("1234567890123456"), false);
  assert.equal(isValidMobileNumber("+91+9876543210"), false);
  assert.equal(isValidMobileNumber("98765abc10"), false);
  assert.equal(isValidMobileNumber("+ (---)"), false);
  assert.equal(isValidMobileNumber(9876543210), false);
});

test("User schema defines partial unique index on mobile and coerces blank strings to null", () => {
  const index = User.schema.indexes().find(
    ([keys, options]) =>
      keys.mobile === 1
      && options.unique === true
      && options.partialFilterExpression?.isDeleted === false
      && options.partialFilterExpression?.mobile?.$type === "string",
  );
  assert.ok(index);

  const blankUser = new User({ name: "Test", email: "t@example.com", password: "secret", role: "507f1f77bcf86cd799439011", mobile: "   " });
  assert.equal(blankUser.mobile, null);
});

test("POST /api/v1/org/register rejects missing or invalid adminMobile with 400", async () => {
  const missing = await invokeApp({
    url: "/api/v1/org/register",
    body: {
      orgName: "Acme Corp",
      adminName: "Jane Doe",
      adminEmail: "jane@acme.com",
      adminPassword: "password123",
    },
  });
  assert.equal(missing.status, 400);
  assert.equal(missing.json?.success, false);
  assert.ok(missing.json?.message);

  for (const invalidMobile of ["123456", "1234567890123456", "abc1234567", "+91+1234567890"]) {
    const res = await invokeApp({
      url: "/api/v1/org/register",
      body: {
        orgName: "Acme Corp",
        adminName: "Jane Doe",
        adminEmail: "jane@acme.com",
        adminMobile: invalidMobile,
        adminPassword: "password123",
      },
    });
    assert.equal(res.status, 400, `Expected 400 for ${invalidMobile}`);
    assert.equal(res.json?.success, false);
    assert.ok(res.json?.message);
  }
});

test("POST /api/v1/org/register returns 409 when adminMobile already exists", async () => {
  const originalUserFindOne = User.findOne;
  User.findOne = (query) => ({
    async lean() {
      if (query.mobile === "+919876543210") {
        return { _id: "507f1f77bcf86cd799439011", mobile: "+919876543210" };
      }
      return null;
    },
  });

  try {
    const res = await invokeApp({
      url: "/api/v1/org/register",
      body: {
        orgName: "Acme Corp",
        adminName: "Jane Doe",
        adminEmail: "jane@acme.com",
        adminMobile: "+91 9876543210",
        adminPassword: "password123",
      },
    });
    assert.equal(res.status, 409);
    assert.equal(res.json?.success, false);
    assert.match(res.json?.message || "", /mobile/i);
  } finally {
    User.findOne = originalUserFindOne;
  }
});

test("POST /api/v1/org/register saves mobile on User and Organization and returns data.admin.mobile", async () => {
  const originals = {
    userFindOne: User.findOne,
    userCreate: User.create,
    orgCreate: Organization.create,
    orgFindById: Organization.findById,
    orgFindByIdAndUpdate: Organization.findByIdAndUpdate,
    roleIndexes: Role.collection.indexes,
    roleCreateIndex: Role.collection.createIndex,
    roleFindOneAndUpdate: Role.findOneAndUpdate,
    subPlanFindOne: SubscriptionPlan.findOne,
    orgSubFindOne: OrganizationSubscription.findOne,
    orgSubCreate: OrganizationSubscription.create,
    auditCreate: AuditLog.create,
  };

  let createdOrgPayload;
  let createdUserPayload;

  User.findOne = () => ({ async lean() { return null; } });
  Organization.create = async (payload) => {
    createdOrgPayload = payload;
    return {
      _id: "6a5bad78359063372d85414c",
      ...payload,
      async save() {
        return this;
      },
    };
  };
  Organization.findById = () => ({
    async select() {
      return { _id: "6a5bad78359063372d85414c", currentSubscriptionId: null };
    },
  });
  Organization.findByIdAndUpdate = async () => ({});
  Role.collection.indexes = async () => [{ name: "name_1_organizationId_1", key: { name: 1, organizationId: 1 }, unique: true }];
  Role.collection.createIndex = async () => "name_1_organizationId_1";
  Role.findOneAndUpdate = async (filter) => ({
    _id: `role_${filter.name}`,
    name: filter.name,
  });
  User.create = async (payload) => {
    createdUserPayload = payload;
    return {
      _id: "6b213e1ff1f5b2027d9bcc19",
      ...payload,
    };
  };
  OrganizationSubscription.findOne = () => ({
    async sort() {
      return { _id: "sub_1", status: "active" };
    },
  });
  AuditLog.create = async () => ({});

  try {
    const res = await invokeApp({
      url: "/api/v1/org/register",
      body: {
        orgName: "Acme Corp",
        adminName: "Jane Doe",
        adminEmail: "jane@acme.com",
        adminMobile: "+91 9876543210",
        adminPassword: "password123",
      },
    });

    assert.equal(res.status, 201);
    assert.equal(res.json?.success, true);
    assert.equal(createdOrgPayload.phone, "+919876543210");
    assert.equal(createdUserPayload.mobile, "+919876543210");
    assert.deepEqual(res.json?.data?.admin, {
      id: "6b213e1ff1f5b2027d9bcc19",
      name: "Jane Doe",
      email: "jane@acme.com",
      mobile: "+919876543210",
    });
  } finally {
    User.findOne = originals.userFindOne;
    User.create = originals.userCreate;
    Organization.create = originals.orgCreate;
    Organization.findById = originals.orgFindById;
    Organization.findByIdAndUpdate = originals.orgFindByIdAndUpdate;
    Role.collection.indexes = originals.roleIndexes;
    Role.collection.createIndex = originals.roleCreateIndex;
    Role.findOneAndUpdate = originals.roleFindOneAndUpdate;
    SubscriptionPlan.findOne = originals.subPlanFindOne;
    OrganizationSubscription.findOne = originals.orgSubFindOne;
    OrganizationSubscription.create = originals.orgSubCreate;
    AuditLog.create = originals.auditCreate;
  }
});

test("POST /api/v1/auth/login returns user.mobile", async () => {
  const originals = {
    userFindOne: User.findOne,
    userUpdateOne: User.updateOne,
    auditCreate: AuditLog.create,
  };

  User.findOne = () => ({
    select() {
      return this;
    },
    populate() {
      return this;
    },
    async exec() {
      return this;
    },
    then(resolve) {
      resolve({
        _id: "6b213e1ff1f5b2027d9bcc19",
        name: "Jane Doe",
        email: "jane@acme.com",
        mobile: "+919876543210",
        tokenVersion: 0,
        role: { _id: "role_admin", name: "Admin", permissions: [], isSystem: false },
        organizationId: {
          _id: "6a5bad78359063372d85414c",
          name: "Acme Corp",
          orgCode: "ORG-123456",
          plan: "free",
          subscriptionStatus: "inactive",
        },
        isLocked: () => false,
        comparePassword: async () => true,
      });
    },
  });
  User.updateOne = async () => ({ acknowledged: true });
  AuditLog.create = async () => ({});

  try {
    const res = await invokeApp({
      url: "/api/v1/auth/login",
      body: {
        email: "jane@acme.com",
        password: "password123",
      },
    });

    assert.equal(res.status, 200);
    assert.equal(res.json?.success, true);
    assert.equal(res.json?.user?.mobile, "+919876543210");
  } finally {
    User.findOne = originals.userFindOne;
    User.updateOne = originals.userUpdateOne;
    AuditLog.create = originals.auditCreate;
  }
});
