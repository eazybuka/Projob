// Transactional email (Gmail SMTP), shared by every function that sends mail.
// Functions that send mail must bind the EMAIL_PASSWORD secret: the transporter
// reads it on first use.
import * as nodemailer from "nodemailer";
import * as logger from "firebase-functions/logger";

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
