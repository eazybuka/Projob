// Transactional email (Gmail SMTP), shared by every function that sends mail.
// Functions that send mail must bind the EMAIL_PASSWORD secret: the transporter
// reads it on first use.
import * as nodemailer from "nodemailer";
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {DEFAULT_APP_URL, PRODUCTION_ORIGINS} from "../payments/callback-url.js";

// Gmail transporter for transactional email. Secrets read lazily at runtime.
let emailTransporter: nodemailer.Transporter | null = null;
/**
 * Get the lazily-initialised, memoized Gmail SMTP transporter used for all
 * transactional email sends.
 * @return {Object} The shared transporter instance.
 */
export function getEmailTransporter(): nodemailer.Transporter {
  if (!emailTransporter) {
    // Pooled: a warm instance reuses the open SMTP connection instead of a
    // fresh TLS + AUTH handshake per mail, which is most of a send's latency
    // (matters for the sign-up code, which the user is waiting on).
    emailTransporter = nodemailer.createTransport({
      service: "gmail",
      pool: true,
      maxConnections: 3,
      auth: {
        user: "eazybuka@gmail.com",
        pass: process.env.EMAIL_PASSWORD || "",
      },
    });
  }
  return emailTransporter;
}

const TRANSIENT_MAIL_ERROR_CODES = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ESOCKET", "EAI_AGAIN"]);

/**
 * Decide whether a nodemailer send failure is worth retrying — transient
 * network errors and SMTP 4xx codes are, permanent failures (bad auth,
 * invalid recipient / SMTP 5xx) are not.
 * @param {any} error The error thrown by transporter.sendMail().
 * @return {boolean} True if the send should be retried.
 */
export function isTransientMailError(error: any): boolean {
  if (error?.code && TRANSIENT_MAIL_ERROR_CODES.has(error.code)) return true;
  // SMTP 4xx = temporary (throttling/greylisting) -> retry. 5xx = permanent -> don't.
  if (typeof error?.responseCode === "number") return error.responseCode >= 400 && error.responseCode < 500;
  return false;
}

/**
 * Send an email, retrying only transient failures (network blips, SMTP 4xx).
 * Permanent failures (bad auth, invalid recipient) fail fast — retrying those
 * just delays the same error and risks the Gmail account being flagged for
 * repeated bad auth attempts.
 * @param {Object} mailOptions The nodemailer message to send.
 * @return {Promise<void>} Resolves once the mail is sent (or all retries are exhausted).
 */
export async function sendMailWithRetry(mailOptions: nodemailer.SendMailOptions): Promise<void> {
  const backoffMs = [1000, 3000, 9000];
  for (let attempt = 0; ; attempt++) {
    try {
      await getEmailTransporter().sendMail(mailOptions);
      return;
    } catch (error: any) {
      if (attempt >= backoffMs.length || !isTransientMailError(error)) throw error;
      logger.log(`✉️ sendMail transient failure (attempt ${attempt + 1}/${backoffMs.length + 1}), retrying in ${backoffMs[attempt]}ms:`, error.message);
      await new Promise((resolve) => setTimeout(resolve, backoffMs[attempt]));
    }
  }
}

/**
 * Escape text for safe placement inside HTML email markup.
 * @param {string} value Untrusted text (e.g. a user's name).
 * @return {string} The escaped text.
 */
export function escapeHtml(value: string): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/* eslint-disable max-len -- email HTML is inline-styled table markup */
// ---------------------------------------------------------------------------
// Email design. Light and simple, like the transactional mail of the large
// marketplaces: the logo, one headline, short text, one clear button, a quiet
// footer. Built for email clients, not browsers: tables and inline styles (no
// flex, gradients, web fonts or SVG, which Gmail and Outlook drop), 560px wide,
// full width on phones. The pieces below compose every email.
// ---------------------------------------------------------------------------
const C = {ink: "#111827", text: "#374151", muted: "#6b7280", faint: "#9ca3af", line: "#e5e7eb", page: "#f3f4f6", brand: "#FFDB58", brandInk: "#111827"};
const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/**
 * A paragraph.
 * @param {string} html Trusted markup (escape user text with escapeHtml first).
 * @return {string} The paragraph.
 */
export const emailP = (html: string): string =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.text};">${html}</p>`;

/**
 * The main call to action: a solid brand button that works in every client.
 * @param {string} label Button text.
 * @param {string} href Where it goes.
 * @return {string} The button.
 */
export const emailButton = (label: string, href: string): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;"><tr><td style="border-radius:8px;background:${C.brand};">` +
  `<a href="${href}" style="display:inline-block;padding:13px 26px;font-family:${FONT};font-size:15px;font-weight:700;color:${C.brandInk};text-decoration:none;border-radius:8px;">${label}</a>` +
  "</td></tr></table>";

/**
 * A one-time code, large and easy to copy.
 * @param {string} code The code.
 * @return {string} The code box.
 */
export const emailCode = (code: string): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:8px 0 24px;"><tr><td align="center" style="background:${C.page};border-radius:10px;padding:18px;">` +
  `<span style="font-family:'SFMono-Regular',Menlo,Consolas,monospace;font-size:32px;font-weight:700;letter-spacing:8px;color:${C.ink};">${code}</span></td></tr></table>`;

/**
 * Label / value rows (amounts, references), like an order summary.
 * @param {Array<Array<string>>} rows Label and value pairs; trusted markup.
 * @return {string} The table.
 */
export const emailDetails = (rows: Array<[string, string]>): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:4px 0 24px;border-top:1px solid ${C.line};">` +
  rows.map(([k, v]) =>
    `<tr><td style="padding:12px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:14px;color:${C.muted};">${k}</td>` +
    `<td align="right" style="padding:12px 0;border-bottom:1px solid ${C.line};font-family:${FONT};font-size:14px;font-weight:600;color:${C.ink};">${v}</td></tr>`).join("") +
  "</table>";

/**
 * Numbered steps, a title and one line each.
 * @param {Array<Array<string>>} steps Title and text pairs; trusted markup.
 * @return {string} The list.
 */
export const emailSteps = (steps: Array<[string, string]>): string =>
  "<table role=\"presentation\" cellpadding=\"0\" cellspacing=\"0\" width=\"100%\" style=\"margin:4px 0 20px;\">" +
  steps.map(([title, text], i) =>
    `<tr><td valign="top" width="36" style="padding:8px 0;"><div style="width:26px;height:26px;border-radius:13px;background:${C.brand};text-align:center;line-height:26px;font-family:${FONT};font-size:13px;font-weight:700;color:${C.brandInk};">${i + 1}</div></td>` +
    `<td valign="top" style="padding:8px 0;font-family:${FONT};font-size:14px;line-height:21px;color:${C.text};"><strong style="color:${C.ink};">${title}</strong><br/>${text}</td></tr>`).join("") +
  "</table>";

/**
 * A quiet note, e.g. a security reminder.
 * @param {string} html Trusted markup.
 * @return {string} The note.
 */
export const emailNote = (html: string): string =>
  `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="margin:8px 0;"><tr><td style="background:${C.page};border-radius:8px;padding:14px 16px;font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};">${html}</td></tr></table>`;

/**
 * The EazyBuka email: logo, headline, body, footer.
 * @param {Object} params preheader: the inbox preview line; headerTitle: the headline;
 *   bodyHtml: trusted markup (use the email* pieces above); headerEmoji: kept for old
 *   callers, no longer shown.
 * @return {string} The complete HTML email document.
 */
export function buildBaseEmail(params: {
    preheader: string;
    headerTitle: string;
    headerEmoji?: string;
    bodyHtml: string;
}): string {
  const year = new Date().getFullYear();
  const appUrl = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;
  const link = (href: string, label: string) => `<a href="${href}" style="color:${C.muted};text-decoration:underline;">${label}</a>`;
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="x-apple-disable-message-reformatting" />
<meta name="color-scheme" content="light only" />
<title>${params.headerTitle}</title>
<style>
  body{margin:0;padding:0;background:${C.page};}
  a{color:${C.ink};}
  @media (max-width:600px){ .eb-card{border-radius:0 !important;} .eb-pad{padding-left:20px !important;padding-right:20px !important;} .eb-h1{font-size:22px !important;line-height:28px !important;} }
  /* Older bodies written with classes keep working. */
  .greeting{margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.ink};font-weight:600;}
  .body-text{margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${C.text};}
  .cta-block{margin:8px 0 24px;}
  .cta-btn{display:inline-block;background:${C.brand};color:${C.brandInk} !important;font-family:${FONT};font-size:15px;font-weight:700;text-decoration:none;padding:13px 26px;border-radius:8px;}
  .info-card,.security-note,.warning-note{background:${C.page};border-radius:8px;padding:14px 16px;margin:8px 0 16px;font-family:${FONT};font-size:13px;line-height:20px;color:${C.muted};}
</style>
</head>
<body style="margin:0;padding:0;background:${C.page};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${params.preheader}&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;</div>
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.page};">
<tr><td align="center" style="padding:24px 0;">
  <table role="presentation" class="eb-card" cellpadding="0" cellspacing="0" width="100%" style="max-width:560px;background:#ffffff;border:1px solid ${C.line};border-top:4px solid ${C.brand};border-radius:12px;">
    <tr><td class="eb-pad" style="padding:24px 36px 20px;border-bottom:1px solid ${C.line};">
      <a href="${appUrl}" style="text-decoration:none;">
        <img src="${appUrl}/icons/pwa-192x192.png" width="36" height="36" alt="" style="display:inline-block;vertical-align:middle;border-radius:8px;border:0;" />
        <span style="display:inline-block;vertical-align:middle;margin-left:10px;font-family:${FONT};font-size:19px;font-weight:800;color:${C.ink};letter-spacing:-0.3px;">EazyBuka</span>
      </a>
    </td></tr>
    <tr><td class="eb-pad" style="padding:28px 36px 8px;">
      <h1 class="eb-h1" style="margin:0 0 20px;font-family:${FONT};font-size:24px;line-height:30px;font-weight:800;color:${C.ink};letter-spacing:-0.3px;">${params.headerTitle}</h1>
      ${params.bodyHtml}
    </td></tr>
    <tr><td class="eb-pad" style="padding:0 36px 24px;">
      <p style="margin:0;font-family:${FONT};font-size:14px;line-height:22px;color:${C.text};">The EazyBuka team</p>
    </td></tr>
    <tr><td class="eb-pad" align="center" style="padding:18px 36px 22px;border-top:1px solid ${C.line};font-family:${FONT};font-size:12px;line-height:19px;color:${C.faint};">
      ${link(`${appUrl}/help`, "Help Center")} &nbsp;&middot;&nbsp; ${link(`${appUrl}/terms`, "Terms")} &nbsp;&middot;&nbsp; ${link(`${appUrl}/privacy`, "Privacy Policy")}<br/>
      You're receiving this because you have an EazyBuka account.<br/>
      &copy; ${year} EazyBuka Technologies Inc. &middot; Lagos, Nigeria
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}
/* eslint-enable max-len */

/** Which app a link in an email opens: buyers/promoters use the user app, sellers/experts/organisers the provider app. */
export type EmailApp = "user" | "provider";

/**
 * @param {EmailApp} app The app to link into.
 * @return {string} Its public origin. The provider app falls back to the user app's
 *   origin (what existing provider emails use) until PROVIDER_APP_URL is set.
 */
export function appOrigin(app: EmailApp): string {
  const userApp = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;
  return app === "provider" ? (process.env.PROVIDER_APP_URL || userApp).replace(/\/$/, "") : userApp;
}

export interface UserEmail {
  subject: string;
  /** Big title in the dark header block. */
  title: string;
  emoji: string;
  /** Plain-text paragraphs; escaped here. */
  paragraphs: string[];
  /** Label/value rows shown in a card (amounts, references…); escaped here. */
  details?: Array<[string, string]>;
  /** Button into the app. */
  cta?: {label: string; path: string; app: EmailApp};
}

export const MAIL_QUEUE = "mail_queue";

/**
 * Detail rows as [label, value], from either shape: pairs (as callers write them, and as older
 * queued mail stored them) or {label, value} (as the queue stores them now).
 * @param {Array<unknown>} rows The stored rows.
 * @return {Array<Array<string>>} Label and value pairs.
 */
export function detailRows(rows: unknown[]): Array<[string, string]> {
  return rows.map((r) => Array.isArray(r) ? [String(r[0] ?? ""), String(r[1] ?? "")] :
    [String((r as {label?: unknown})?.label ?? ""), String((r as {value?: unknown})?.value ?? "")]);
}
/** Queued emails are deleted after this long, if a Firestore TTL policy is set on `expireAt`. */
const MAIL_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Email a user by id, in the shared EazyBuka shell. Queues it: one small
 * Firestore write, so the request it's part of doesn't wait on Gmail. The
 * processMailQueue trigger (src/mail-queue.ts) renders and sends it, retrying
 * temporary failures; a mail that keeps failing is marked failed and raises an
 * admin alert. Never throws, so it can't fail the action it reports. Callers
 * need no secret.
 * @param {string} userId The recipient.
 * @param {UserEmail} email What to say.
 * @return {Promise<void>} Resolves once queued (or skipped, logged).
 */
export async function sendUserEmail(userId: string, email: UserEmail): Promise<void> {
  if (!userId) return;
  try {
    await admin.firestore().collection(MAIL_QUEUE).add({
      userId,
      // Firestore doesn't allow a list inside a list (the emulator refuses it), so the rows are
      // stored as {label, value}; renderUserEmail reads both shapes.
      email: {...email, details: email.details?.map(([label, value]) => ({label, value}))},
      status: "pending",
      attempts: 0,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      expireAt: admin.firestore.Timestamp.fromMillis(Date.now() + MAIL_KEEP_MS),
    });
  } catch (err: any) {
    logger.error(`❌ Could not queue "${email.subject}" for ${userId}:`, err?.message || err);
  }
}

/**
 * Turn a queued email into the message to send. Pure (unit-tested).
 * @param {FirebaseFirestore.DocumentData} user The recipient's users/{id} document.
 * @param {UserEmail} email What to say.
 * @return {{to: string, subject: string, html: string} | null} The message, or null when the user has no email.
 */
export function renderUserEmail(
  user: FirebaseFirestore.DocumentData, email: UserEmail
): {to: string; subject: string; html: string} | null {
  const to = String(user.email || "").trim();
  if (!to) return null;
  const name = String(user.firstName || user.fullName || user.displayName || user.userName || "there").split(" ")[0];
  const html = buildBaseEmail({
    preheader: escapeHtml(email.paragraphs[0] || email.title),
    headerTitle: escapeHtml(email.title),
    bodyHtml: emailP(`Hi ${escapeHtml(name)},`) +
      email.paragraphs.map((p) => emailP(escapeHtml(p))).join("") +
      (email.details?.length ? emailDetails(detailRows(email.details).map(([k, v]) => [escapeHtml(k), escapeHtml(v)])) : "") +
      (email.cta ? emailButton(escapeHtml(email.cta.label), `${appOrigin(email.cta.app)}${email.cta.path}`) : ""),
  });
  return {to, subject: email.subject, html};
}

/**
 * @param {number} n Naira.
 * @return {string} e.g. ₦12,500.
 */
export const naira = (n: number) => `₦${(Number(n) || 0).toLocaleString("en-NG")}`;
