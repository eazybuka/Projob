import {FieldValue, getFirestore} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onRequest} from "firebase-functions/v2/https";
import {createHash} from "crypto";
import {sendMailWithRetry} from "./shared/email.js";

// =============================================================================
// LANDING PAGE CONTACT FORM
//
// The landing page (apps/landing) posts its contact form here as
// application/x-www-form-urlencoded. Each message is saved to
// contact_messages/{id} (backend-write only; no client rule) and emailed to
// the team inbox with the sender as Reply-To.
//
// The form script (php-email-form/validate.js) treats a body of exactly "OK"
// as success and shows any other body as the error, so errors are plain text.
// =============================================================================

const db = () => getFirestore();

export const CONTACT_MESSAGES = "contact_messages";
const CONTACT_RATE_LIMITS = "contact_rate_limits";
const TEAM_INBOX = "eazybuka@gmail.com";
const MAX_PER_HOUR = 5;

const LIMITS = {name: 100, email: 200, subject: 150, message: 5000};
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface ContactMessage {
  name: string;
  email: string;
  subject: string;
  message: string;
}

export type ParsedContact =
  | {ok: true; value: ContactMessage}
  | {ok: false; error: string}
  | {ok: false; spam: true};

/**
 * Validate and trim a contact form body.
 * @param {Record<string, unknown>} body The parsed request body.
 * @return {ParsedContact} The clean message, a user-facing error, or spam.
 */
export function parseContactMessage(body: Record<string, unknown> | undefined): ParsedContact {
  const field = (key: string) => (typeof body?.[key] === "string" ? (body[key] as string).trim() : "");

  // Honeypot: the "website" input is hidden from people, so only bots fill it.
  if (field("website")) return {ok: false, spam: true};

  const value: ContactMessage = {
    name: field("name"),
    email: field("email").toLowerCase(),
    subject: field("subject"),
    message: field("message"),
  };

  for (const key of Object.keys(LIMITS) as (keyof ContactMessage)[]) {
    if (!value[key]) return {ok: false, error: "Please fill in every field."};
    if (value[key].length > LIMITS[key]) return {ok: false, error: `Your ${key} is too long.`};
  }
  if (!EMAIL_RE.test(value.email)) return {ok: false, error: "Please enter a valid email address."};

  return {ok: true, value};
}

/**
 * Count a submission against the sender's hourly allowance.
 * @param {string} ip The caller's IP address.
 * @return {Promise<boolean>} False once the sender is over the limit.
 */
async function withinRateLimit(ip: string): Promise<boolean> {
  const ref = db().collection(CONTACT_RATE_LIMITS).doc(createHash("sha256").update(ip).digest("hex"));
  return db().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const nowMs = Date.now();
    const windowStart = snap.get("windowStart") as number | undefined;
    const count = snap.get("count") as number | undefined;
    if (!windowStart || nowMs - windowStart > 60 * 60 * 1000) {
      tx.set(ref, {windowStart: nowMs, count: 1});
      return true;
    }
    if ((count || 0) >= MAX_PER_HOUR) return false;
    tx.update(ref, {count: FieldValue.increment(1)});
    return true;
  });
}

export const submitContactMessage = onRequest(
  {region: "us-central1", secrets: ["EMAIL_PASSWORD"], cors: true, maxInstances: 5},
  async (req, res) => {
    if (req.method !== "POST") {
      res.status(405).send("Method not allowed.");
      return;
    }

    const parsed = parseContactMessage(req.body);
    if ("spam" in parsed) {
      res.send("OK");
      return;
    }
    if (!parsed.ok) {
      res.status(400).send(parsed.error);
      return;
    }

    try {
      if (!(await withinRateLimit(req.ip || "unknown"))) {
        res.status(429).send("You've sent a few messages already. Please try again in an hour.");
        return;
      }

      const msg = parsed.value;
      const ref = await db().collection(CONTACT_MESSAGES).add({
        ...msg,
        status: "new",
        createdAt: FieldValue.serverTimestamp(),
      });

      // The message is saved, so a mail failure is logged rather than shown.
      try {
        await sendMailWithRetry({
          from: `EazyBuka Website <${TEAM_INBOX}>`,
          to: TEAM_INBOX,
          replyTo: `${msg.name} <${msg.email}>`,
          subject: `[Contact] ${msg.subject}`,
          text: `From: ${msg.name} <${msg.email}>\nMessage ID: ${ref.id}\n\n${msg.message}`,
        });
      } catch (error: any) {
        logger.error(`✉️ Contact message ${ref.id} saved but email failed:`, error.message);
      }

      res.send("OK");
    } catch (error: any) {
      logger.error("Contact form submission failed:", error.message);
      res.status(500).send("Sorry, we couldn't send your message. Please email us at eazybuka@gmail.com.");
    }
  },
);
