import Razorpay from "razorpay";
import dotenv from "dotenv";
import { ApiError } from "../utils/ApiError.js";

dotenv.config({ quiet: true });

let razorpayClient = null;
let cachedKeyId = null;
let cachedKeySecret = null;

export const getRazorpayCredentials = () => {
  const keyId = process.env.RAZORPAY_KEY_ID?.trim();
  const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();

  if (!keyId || !keySecret) {
    throw new ApiError(503, "Razorpay payment gateway is not configured");
  }

  return { keyId, keySecret };
};

export const getRazorpayClient = () => {
  const { keyId, keySecret } = getRazorpayCredentials();

  if (!razorpayClient || cachedKeyId !== keyId || cachedKeySecret !== keySecret) {
    razorpayClient = new Razorpay({
      key_id: keyId,
      key_secret: keySecret,
    });
    cachedKeyId = keyId;
    cachedKeySecret = keySecret;
  }

  return razorpayClient;
};