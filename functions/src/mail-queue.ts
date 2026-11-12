// =============================================================================
// MAIL QUEUE — sends the emails sendUserEmail queued (src/shared/email.ts).
//
// Requests only write mail_queue/{id}; this trigger renders and sends it, so
// a slow or failing Gmail never holds up a checkout or a withdrawal (each
// function serves few requests at once; see src/options.ts).
//
//   pending ──send──▶ sent
//      │ temporary failure (network, SMTP 4xx): attempts+1, throw → the
//      │   platform retries the trigger with backoff (retry: true)
//      └ permanent failure (bad address, bad auth, SMTP 5xx), or
//        MAX_MAIL_ATTEMPTS reached ──▶ failed + admin alert (the dead letters)
//
// Safe to run twice for one mail: a mail already sent or failed is skipped.
// To resend failed mail: set its status back to "pending" and attempts to 0,
// then copy it to a new document (a trigger fires only on create).
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {onDocumentCreated} from "firebase-functions/v2/firestore";
import {MAIL_QUEUE, UserEmail, getEmailTransporter, isTransientMailError, renderUserEmail} from "./shared/email.js";
import {raiseAlert} from "./payments/alerts.js";

export const MAX_MAIL_ATTEMPTS = 5;

/**
 * What to do after a failed send. Pure (unit-tested).
 * @param {unknown} error What sendMail threw.
 * @param {number} attempts Tries so far, including this one.
 * @return {"retry" | "fail"} Retry later, or give up.
 */
export function mailFailureAction(error: unknown, attempts: number): "retry" | "fail" {
  return isTransientMailError(error) && attempts < MAX_MAIL_ATTEMPTS ? "retry" : "fail";
}

export const processMailQueue = onDocumentCreated(
  {
    document: `${MAIL_QUEUE}/{mailId}`,
    region: "us-central1",
    secrets: ["EMAIL_PASSWORD"],
    retry: true,
    // One SMTP account: a few senders at a time is plenty, and keeps Gmail from throttling us.
    maxInstances: 3,
  },
  async (event) => {
    const ref = event.data?.ref;
    if (!ref) return;
    const db = admin.firestore();
    // Read it fresh: on a retry the event's copy is the original.
    const mail = (await ref.get()).data();
    if (!mail || mail.status !== "pending") return;
    const email = mail.email as UserEmail;
    const attempts = (Number(mail.attempts) || 0) + 1;

    try {
      const user = (await db.collection("users").doc(String(mail.userId)).get()).data() || {};
      const message = renderUserEmail(user, email);
      if (!message) {
        await ref.update({status: "skipped", reason: "no_email", attempts, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
        return;
      }
      await getEmailTransporter().sendMail({from: "EazyBuka <eazybuka@gmail.com>", ...message});
      await ref.update({status: "sent", attempts, sentAt: admin.firestore.FieldValue.serverTimestamp()});
      logger.log(`✉️ "${email.subject}" sent to user ${mail.userId}`);
    } catch (error: any) {
      const action = mailFailureAction(error, attempts);
      const lastError = String(error?.message || error).slice(0, 500);
      if (action === "retry") {
        await ref.update({attempts, lastError, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
        logger.warn(`✉️ "${email?.subject}" to ${mail.userId}: attempt ${attempts} failed, retrying:`, lastError);
        throw error; // the platform retries this trigger with backoff
      }
      await ref.update({status: "failed", attempts, lastError, failedAt: admin.firestore.FieldValue.serverTimestamp()});
      logger.error(`❌ "${email?.subject}" to ${mail.userId} failed for good after ${attempts} attempt(s):`, lastError);
      // One alert per hour however many mails fail (raiseAlert counts repeats).
      await raiseAlert(db, {
        kind: "email_failed",
        key: "mail_queue",
        subject: "Emails are failing to send",
        message: `"${email?.subject}" to user ${mail.userId} failed after ${attempts} attempt(s): ${lastError}. ` +
          `Failed mails are in ${MAIL_QUEUE} with status "failed".`,
        details: {mailId: ref.id, userId: String(mail.userId), attempts},
      }).catch((e) => logger.error("Could not raise the email alert:", e));
    }
  }
);
