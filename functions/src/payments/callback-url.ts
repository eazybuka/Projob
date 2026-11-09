import * as logger from "firebase-functions/logger";

// Frontend origins Paystack is allowed to redirect back to after payment.
// localhost (any port) is always accepted for local development; production
// origins come from ALLOWED_ORIGINS (comma-separated) or APP_URL. Set APP_URL
// (or ALLOWED_ORIGINS) to your Vercel URL in the deployed function's env.
// Public site used in emails when APP_URL/ALLOWED_ORIGINS isn't set.
// TODO: confirm once the eazybuka.com domain is live.
export const DEFAULT_APP_URL = "https://eazybuka.com";

export const PRODUCTION_ORIGINS = (process.env.ALLOWED_ORIGINS || process.env.APP_URL || "")
  .split(",")
  .map((o) => o.trim().replace(/\/+$/, ""))
  .filter(Boolean);

/**
 * Build the Paystack callback_url from the client-supplied origin, validated
 * against an allowlist so it can't be turned into an open redirect.
 *  - Local dev (http://127.0.0.1:5173 or http://localhost:5173) → redirects back to local dev server.
 *  - Production (your Vercel origin, listed in APP_URL/ALLOWED_ORIGINS) → Vercel.
 *  - Missing / unrecognised origin → falls back to first production origin or http://127.0.0.1:5173.
 * @param {string} [requestedOrigin] The client-supplied origin to validate.
 * @return {string} The resolved Paystack callback URL.
 */
export function resolveCallbackUrl(requestedOrigin?: string): string {
  const origin = (requestedOrigin || "").trim().replace(/\/+$/, "");
  const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
  const isAllowed = isLocalhost || PRODUCTION_ORIGINS.includes(origin);
  const chosen = isAllowed ? origin : (PRODUCTION_ORIGINS[0] || "http://127.0.0.1:5173");
  logger.log(`💳 callback_url resolved to ${chosen}/payment/callback (from origin="${origin}", allowed=${isAllowed})`);
  return `${chosen}/payment/callback`;
}
