// Termii (https://developers.termii.com) delivers phone verification codes.
// We generate and check the codes ourselves (see sendPhoneVerificationCode in
// index.ts); Termii is only the delivery channel, so every channel is
// verified the same way. Only SMS is switched on for now (PHONE_CODE_CHANNELS).
//
// Functions that call this must bind the secrets TERMII_API_KEY,
// TERMII_BASE_URL (the base URL shown on your Termii dashboard, e.g.
// https://v3.api.termii.com) and TERMII_SENDER_ID (an approved sender ID).
import * as logger from "firebase-functions/logger";

export const TERMII_SECRETS = ["TERMII_API_KEY", "TERMII_BASE_URL", "TERMII_SENDER_ID"];

export type PhoneCodeChannel = "sms" | "whatsapp" | "voice";

// Channels clients may ask for; anything else falls back to SMS. WhatsApp and
// voice codes are off for now: add "whatsapp" / "voice" back here (and the
// buttons in apps/provider/src/components/verification/phone-verification-card.tsx)
// once Termii enables them on the account.
export const PHONE_CODE_CHANNELS: readonly PhoneCodeChannel[] = ["sms"];

/** Thrown when Termii refuses or fails a send; `retryable` is false for config problems. */
export class TermiiError extends Error {
  /**
   * @param {string} message What went wrong.
   * @param {boolean} retryable Whether trying again later could succeed.
   */
  constructor(message: string, readonly retryable: boolean) {
    super(message);
  }
}

/**
 * Read the Termii settings from the bound secrets.
 * @return {{apiKey: string, baseUrl: string, senderId: string}} The settings.
 */
function termiiConfig(): {apiKey: string; baseUrl: string; senderId: string} {
  const apiKey = (process.env.TERMII_API_KEY || "").trim();
  const baseUrl = (process.env.TERMII_BASE_URL || "").trim().replace(/\/+$/, "");
  const senderId = (process.env.TERMII_SENDER_ID || "").trim();
  if (!apiKey || !baseUrl || !senderId) {
    throw new TermiiError("Termii is not configured (TERMII_API_KEY / TERMII_BASE_URL / TERMII_SENDER_ID).", false);
  }
  return {apiKey, baseUrl, senderId};
}

/**
 * POST a JSON body to a Termii endpoint and return the parsed reply.
 * @param {string} url The full endpoint URL.
 * @param {Record<string, unknown>} body The request body (includes api_key).
 * @return {Promise<Record<string, unknown>>} Termii's JSON reply.
 */
async function postTermii(url: string, body: Record<string, unknown>): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
  } catch (error) {
    throw new TermiiError(`Termii request failed: ${(error as Error)?.message || error}`, true);
  }
  const text = await response.text();
  let json: Record<string, unknown> = {};
  try {
    json = text ? JSON.parse(text) : {};
  } catch {
    // Non-JSON error page; keep the raw text for the log below.
  }
  if (!response.ok) {
    // 4xx is usually our setup (bad key, sender ID or route not enabled), 5xx is theirs.
    logger.error(`❌ Termii ${response.status} from ${url.replace(/^https?:\/\/[^/]+/, "")}:`, text.slice(0, 500));
    throw new TermiiError(`Termii returned ${response.status}`, response.status >= 500);
  }
  return json;
}

/**
 * Deliver a verification code to a phone.
 * @param {PhoneCodeChannel} channel SMS (DND route), WhatsApp, or a voice call.
 * @param {string} e164 The number in E.164 form, e.g. +2348012345678.
 * @param {string} code The 6-digit code to deliver.
 * @return {Promise<void>} Resolves once Termii accepts the message.
 */
export async function sendPhoneCode(channel: PhoneCodeChannel, e164: string, code: string): Promise<void> {
  const {apiKey, baseUrl, senderId} = termiiConfig();
  const to = e164.replace(/^\+/, "");

  if (channel === "voice") {
    // A call that reads our code out loud.
    await postTermii(`${baseUrl}/api/sms/otp/call`, {
      api_key: apiKey,
      phone_number: to,
      code: Number(code),
    });
    return;
  }

  if (channel === "whatsapp") {
    // WhatsApp OTP: the message body is the code itself (4-6 digits). Termii
    // has to enable this channel on the account.
    await postTermii(`${baseUrl}/api/sms/send`, {
      api_key: apiKey,
      to,
      from: senderId,
      sms: code,
      type: "plain",
      channel: "whatsapp_otp",
    });
    return;
  }

  // SMS over the DND route: Termii's route for OTPs, delivered even to numbers
  // on Do-Not-Disturb. The generic route is blocked for DND numbers.
  await postTermii(`${baseUrl}/api/sms/send`, {
    api_key: apiKey,
    to,
    from: senderId,
    // Must match the template approved on Termii word for word; only the code varies:
    // "Your EazyBuka verification code is {{OTP}}. This code expires in 10 minutes. Do not share with anyone."
    sms: `Your EazyBuka verification code is ${code}. This code expires in 10 minutes. Do not share with anyone.`,
    type: "plain",
    channel: "dnd",
  });
}
