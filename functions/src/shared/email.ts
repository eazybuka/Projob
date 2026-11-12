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

/* eslint-disable max-len -- the inline SVG logo below is one long path */
/**
 * Render the shared EazyBuka-branded HTML email shell (header, accent bar,
 * content card, footer) around a caller-supplied body.
 * @param {{preheader: string, headerTitle: string, headerEmoji: string, bodyHtml: string}} params The email's variable content.
 * @return {string} The complete HTML email document.
 */
export function buildBaseEmail(params: {
    preheader: string;
    headerTitle: string;
    headerEmoji: string;
    bodyHtml: string;
}): string {
  const year = new Date().getFullYear();
  const appUrl = PRODUCTION_ORIGINS[0] || DEFAULT_APP_URL;
  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <title>${params.headerTitle} — EazyBuka</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap');
    *{box-sizing:border-box;margin:0;padding:0;}
    body{font-family:'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;background-color:#f1f5f9;color:#1e293b;-webkit-font-smoothing:antialiased;}
    table{border-collapse:collapse;mso-table-lspace:0;mso-table-rspace:0;}
    img{border:0;max-width:100%;}
    .email-wrapper{width:100%;background-color:#f1f5f9;padding:40px 16px;}
    .email-card{max-width:600px;margin:0 auto;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 4px 24px rgba(0,0,0,0.08);}
    .email-header{background:#0f172a;padding:24px 32px;}
    .email-accent-bar{height:4px;background:linear-gradient(90deg,#FFDB58 0%,#F59E0B 50%,#FFDB58 100%);}
    .email-title-block{background:linear-gradient(160deg,#0f172a 0%,#1e293b 100%);padding:40px 40px 36px;text-align:center;}
    .email-content{padding:40px 40px 32px;}
    .greeting{font-size:17px;font-weight:700;color:#0f172a;margin-bottom:12px;}
    .body-text{font-size:15px;color:#475569;line-height:1.75;margin-bottom:16px;}
    .feature-list{background:#f8fafc;border:1px solid #e2e8f0;border-radius:14px;padding:8px 20px;margin:24px 0;}
    .feature-item{display:flex;align-items:flex-start;gap:14px;padding:14px 0;border-bottom:1px solid #f1f5f9;}
    .feature-item:last-child{border-bottom:none;}
    .feature-icon{width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#FFDB58,#F59E0B);display:flex;align-items:center;justify-content:center;font-size:14px;flex-shrink:0;margin-top:1px;text-align:center;line-height:32px;}
    .feature-text{font-size:14px;color:#334155;line-height:1.6;}
    .feature-label{font-size:13px;font-weight:700;color:#0f172a;display:block;margin-bottom:2px;}
    .cta-block{text-align:center;margin:32px 0 24px;}
    .cta-btn{display:inline-block;background:linear-gradient(135deg,#FFDB58 0%,#F59E0B 100%);color:#0f172a;font-size:15px;font-weight:800;text-decoration:none;padding:16px 40px;border-radius:50px;letter-spacing:-0.2px;box-shadow:0 4px 16px rgba(245,158,11,0.40);}
    .info-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:16px 20px;margin:20px 0;}
    .info-row{display:flex;align-items:center;gap:12px;padding:8px 0;border-bottom:1px solid #f1f5f9;}
    .info-row:last-child{border-bottom:none;}
    .security-note{background:#f0fdf4;border:1px solid #bbf7d0;border-radius:10px;padding:14px 18px;margin-top:20px;font-size:13px;color:#166534;line-height:1.6;}
    .warning-note{background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 18px;margin-top:20px;font-size:13px;color:#92400e;line-height:1.6;}
    .email-footer{background:#f8fafc;border-top:1px solid #e2e8f0;padding:24px 40px;text-align:center;}
    .footer-text{font-size:12px;color:#94a3b8;line-height:1.7;}
    .footer-link{color:#64748b;text-decoration:underline;}
    @media(max-width:600px){.email-content{padding:28px 22px 24px;}.email-title-block{padding:30px 22px;}.email-footer{padding:20px 22px;}.cta-btn{padding:14px 28px;}.email-header{padding:20px 22px;}}
  </style>
</head>
<body>
  <div style="display:none;max-height:0;overflow:hidden;font-size:1px;line-height:1px;color:#f1f5f9;">${params.preheader}&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;&nbsp;&#8204;</div>
  <div class="email-wrapper">
    <div class="email-card">

      <!-- Header -->
      <div class="email-header">
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="vertical-align:middle;">
              <table cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle;">
                    <div style="width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,#FFDB58,#F59E0B);text-align:center;line-height:36px;">
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="#0f172a" style="vertical-align:middle;"><path d="M14 4.4375C15.3462 4.4375 16.4375 3.34619 16.4375 2H17.5625C17.5625 3.34619 18.6538 4.4375 20 4.4375V5.5625C18.6538 5.5625 17.5625 6.65381 17.5625 8H16.4375C16.4375 6.65381 15.3462 5.5625 14 5.5625V4.4375ZM1 11C4.31371 11 7 8.31371 7 5H9C9 8.31371 11.6863 11 15 11V13C11.6863 13 9 15.6863 9 19H7C7 15.6863 4.31371 13 1 13V11ZM17.25 14C17.25 15.7949 15.7949 17.25 14 17.25V18.75C15.7949 18.75 17.25 20.2051 17.25 22H18.75C18.75 20.2051 20.2051 18.75 22 18.75V17.25C20.2051 17.25 18.75 15.7949 18.75 14H17.25Z"/></svg>
                    </div>
                  </td>
                  <td style="vertical-align:middle;padding-left:12px;">
                    <span style="font-size:20px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;">EazyBuka</span>
                    <span style="font-size:10px;color:#FFDB58;font-weight:600;margin-left:8px;text-transform:uppercase;letter-spacing:1.5px;">Trusted Services</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </div>

      <!-- Amber accent bar -->
      <div class="email-accent-bar"></div>

      <!-- Dark title block -->
      <div class="email-title-block">
        <div style="font-size:44px;margin-bottom:14px;">${params.headerEmoji}</div>
        <h1 style="font-size:26px;font-weight:900;color:#ffffff;letter-spacing:-0.5px;margin:0;line-height:1.2;">${params.headerTitle}</h1>
      </div>

      <!-- Body content -->
      <div class="email-content">
        ${params.bodyHtml}
      </div>

      <!-- Footer -->
      <div class="email-footer">
        <p class="footer-text">
          &copy; ${year} EazyBuka Technologies Ltd. All rights reserved.<br/>
          <a href="${appUrl}" class="footer-link">Visit EazyBuka</a> &nbsp;&middot;&nbsp;
          <a href="${appUrl}/help" class="footer-link">Help Center</a> &nbsp;&middot;&nbsp;
          <a href="${appUrl}/privacy" class="footer-link">Privacy Policy</a>
        </p>
        <p class="footer-text" style="margin-top:10px;font-size:11px;color:#cbd5e1;">
          You're receiving this email because you have a EazyBuka account.<br/>
          EazyBuka Technologies Ltd &mdash; Lagos, Nigeria.
        </p>
      </div>

    </div>
  </div>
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
      email,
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
  const details = email.details?.length ?
    `<div class="info-card">${email.details.map(([k, v]) =>
      `<p class="body-text" style="margin:4px 0;"><strong>${escapeHtml(k)}:</strong> ${escapeHtml(v)}</p>`).join("")}</div>` :
    "";
  const cta = email.cta ?
    `<div class="cta-block"><a href="${appOrigin(email.cta.app)}${email.cta.path}" class="cta-btn">${escapeHtml(email.cta.label)} &rarr;</a></div>` :
    "";
  const html = buildBaseEmail({
    preheader: escapeHtml(email.paragraphs[0] || email.title),
    headerTitle: escapeHtml(email.title),
    headerEmoji: email.emoji,
    bodyHtml: `<p class="greeting">Hi ${escapeHtml(name)},</p>` +
      email.paragraphs.map((p) => `<p class="body-text">${escapeHtml(p)}</p>`).join("") + details + cta,
  });
  return {to, subject: email.subject, html};
}

/**
 * @param {number} n Naira.
 * @return {string} e.g. ₦12,500.
 */
export const naira = (n: number) => `₦${(Number(n) || 0).toLocaleString("en-NG")}`;
