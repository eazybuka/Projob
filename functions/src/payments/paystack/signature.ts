import {createHmac, timingSafeEqual} from "crypto";

/**
 * Check the `x-paystack-signature` header of a webhook call. Paystack signs
 * the exact raw request body with HMAC-SHA512 using our secret key; anything
 * else (a forged call, or a body altered in transit) fails.
 * @param {Buffer} rawBody The request body exactly as received (not re-serialised JSON).
 * @param {string | undefined} signature The x-paystack-signature header value.
 * @param {string} secretKey The Paystack secret key.
 * @return {boolean} Whether the signature is valid.
 */
export function isValidPaystackSignature(rawBody: Buffer, signature: string | undefined, secretKey: string): boolean {
  if (!signature || !secretKey || !rawBody?.length) return false;
  const expected = Buffer.from(createHmac("sha512", secretKey).update(rawBody).digest("hex"), "utf8");
  const given = Buffer.from(signature.trim().toLowerCase(), "utf8");
  return expected.length === given.length && timingSafeEqual(expected, given);
}
