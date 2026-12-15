import { SubscriptionEvent } from "../../models/internal/subscriptionEvent.model.js";
import { ApiError } from "../../utils/ApiError.js";
export const ALLOWED_TRANSITIONS = Object.freeze({ trial: ["active", "expired", "cancelled"], active: ["suspended", "cancelled", "expired", "past_due"], past_due: ["active", "suspended", "expired", "cancelled"], suspended: ["active", "cancelled"], expired: ["cancelled"], cancelled: [] });
export const assertTransition = (from, to) => { if (from !== to && !ALLOWED_TRANSITIONS[from]?.includes(to)) throw new ApiError(409, `Invalid subscription transition: ${from} to ${to}`, true, "INVALID_SUBSCRIPTION_TRANSITION"); };
export const recordSubscriptionEvent = (values, options = {}) => SubscriptionEvent.create([values], options);
