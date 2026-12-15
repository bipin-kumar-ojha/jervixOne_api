import assert from "node:assert/strict";
import test from "node:test";
import { getRazorpayClient, getRazorpayCredentials } from "../src/config/razorpay.js";
import { ApiError } from "../src/utils/ApiError.js";

test("razorpay config throws ApiError 503 when credentials are missing", () => {
  const prevKeyId = process.env.RAZORPAY_KEY_ID;
  const prevKeySecret = process.env.RAZORPAY_KEY_SECRET;

  try {
    delete process.env.RAZORPAY_KEY_ID;
    delete process.env.RAZORPAY_KEY_SECRET;

    assert.throws(
      () => getRazorpayCredentials(),
      (err) => err instanceof ApiError && err.statusCode === 503,
    );
    assert.throws(
      () => getRazorpayClient(),
      (err) => err instanceof ApiError && err.statusCode === 503,
    );
  } finally {
    if (prevKeyId !== undefined) process.env.RAZORPAY_KEY_ID = prevKeyId;
    if (prevKeySecret !== undefined) process.env.RAZORPAY_KEY_SECRET = prevKeySecret;
  }
});

test("razorpay config initializes client lazily when credentials are set", () => {
  const prevKeyId = process.env.RAZORPAY_KEY_ID;
  const prevKeySecret = process.env.RAZORPAY_KEY_SECRET;

  try {
    process.env.RAZORPAY_KEY_ID = "rzp_test_123456";
    process.env.RAZORPAY_KEY_SECRET = "secret_123456";

    const creds = getRazorpayCredentials();
    assert.equal(creds.keyId, "rzp_test_123456");
    assert.equal(creds.keySecret, "secret_123456");

    const client = getRazorpayClient();
    assert.equal(client.key_id, "rzp_test_123456");
    assert.equal(client.key_secret, "secret_123456");
    assert.equal(getRazorpayClient(), client);
  } finally {
    if (prevKeyId !== undefined) {
      process.env.RAZORPAY_KEY_ID = prevKeyId;
    } else {
      delete process.env.RAZORPAY_KEY_ID;
    }
    if (prevKeySecret !== undefined) {
      process.env.RAZORPAY_KEY_SECRET = prevKeySecret;
    } else {
      delete process.env.RAZORPAY_KEY_SECRET;
    }
  }
});
