// Who hears about what in the promoter programme. The message builders are
// pure (unit-tested in test/promo-notifications.test.ts); the senders are best
// effort and never throw, so a notification can't fail the action it reports.
import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {onDocumentWritten} from "firebase-functions/v2/firestore";
import {sendInAppNotificationAndPush} from "../shared/notifications.js";
import {naira, sendUserEmail} from "../shared/email.js";

const db = () => admin.firestore();

// Where each side manages promotions.
export const PROMOTER_LINK = "/promote"; // user app
export const PROVIDER_PROMOTERS_LINK = "/marketplace/promoters"; // provider app

export interface Message {
  title: string;
  body: string;
}

type Amount = {type?: string; value?: number; maxAmount?: number | null} | null | undefined;

/**
 * @param {Amount} a A commission or discount.
 * @return {string} How a promoter would say it, e.g. "10% (max ₦2,000)", "₦500", "none".
 */
export function describeAmount(a: Amount): string {
  if (!a || a.type === "none" || !a.type) return "none";
  if (a.type === "percentage") return `${a.value}%${a.maxAmount ? ` (max ${naira(a.maxAmount)})` : ""}`;
  return naira(Number(a.value) || 0);
}

const millis = (v: any): number | null => (v == null ? null : typeof v === "number" ? v : v.toMillis?.() ?? null);
const day = (ms: number | null) => (ms == null ? "no end date" :
  new Date(ms).toLocaleDateString("en-NG", {day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Lagos"}));
const sameAmount = (a: Amount, b: Amount) => describeAmount(a) === describeAmount(b);
const scopeKey = (s: any) => (s?.type === "products" ? `p:${[...(s.productIds || [])].sort().join(",")}` : "all");

/**
 * What changed in a campaign's terms that a promoter should know about.
 * Status and bookkeeping fields are ignored; see campaignStatusMessage.
 * @param {FirebaseFirestore.DocumentData} before The campaign before the edit.
 * @param {FirebaseFirestore.DocumentData} after The campaign after it.
 * @return {string[]} One line per change, e.g. "Commission: 10% → 8%". Empty if nothing material changed.
 */
export function campaignChanges(before: FirebaseFirestore.DocumentData, after: FirebaseFirestore.DocumentData): string[] {
  const out: string[] = [];
  if (!sameAmount(before.commission, after.commission)) {
    out.push(`Commission: ${describeAmount(before.commission)} → ${describeAmount(after.commission)}`);
  }
  if (!sameAmount(before.buyerDiscount, after.buyerDiscount)) {
    out.push(`Buyer discount: ${describeAmount(before.buyerDiscount)} → ${describeAmount(after.buyerDiscount)}`);
  }
  if (scopeKey(before.productScope) !== scopeKey(after.productScope)) {
    out.push(after.productScope?.type === "products" ?
      `Products: now ${after.productScope.productIds?.length || 0} selected product(s)` :
      "Products: now all of the seller's products");
  }
  if ((Number(before.minOrderAmount) || 0) !== (Number(after.minOrderAmount) || 0)) {
    out.push(`Minimum order: ${naira(before.minOrderAmount)} → ${naira(after.minOrderAmount)}`);
  }
  if (millis(before.endsAt) !== millis(after.endsAt)) {
    out.push(`End date: ${day(millis(before.endsAt))} → ${day(millis(after.endsAt))}`);
  }
  if ((before.budgetCap ?? null) !== (after.budgetCap ?? null)) {
    out.push(`Commission budget: ${before.budgetCap ? naira(before.budgetCap) : "no cap"} → ${after.budgetCap ? naira(after.budgetCap) : "no cap"}`);
  }
  if ((before.perBuyerLimit ?? null) !== (after.perBuyerLimit ?? null)) {
    out.push(`Uses per buyer: ${before.perBuyerLimit ?? "unlimited"} → ${after.perBuyerLimit ?? "unlimited"}`);
  }
  return out;
}

/**
 * The message for a campaign's status change, or null when members needn't hear.
 * @param {string} from Status before.
 * @param {string} to Status after.
 * @param {string} title The campaign title.
 * @param {string} seller The provider's name.
 * @param {"provider" | "schedule"} by Who ended it, for "ended".
 * @return {Message | null} What to tell members.
 */
export function campaignStatusMessage(
  from: string, to: string, title: string, seller: string, by: "provider" | "schedule" = "provider"
): Message | null {
  if (from === to) return null;
  if (to === "paused" && from === "active") {
    return {title: "Campaign paused", body: `${seller} paused "${title}". Your code won't give discounts or earn commission until it's resumed.`};
  }
  if (to === "active" && from === "paused") {
    return {title: "Campaign resumed", body: `"${title}" by ${seller} is running again. Your code works and earns commission.`};
  }
  if (to === "ended") {
    return {
      title: "Campaign ended",
      body: by === "schedule" ?
        `"${title}" by ${seller} reached its end date. Your code no longer works; commission on orders already placed is still paid.` :
        `${seller} ended "${title}". Your code no longer works; commission on orders already placed is still paid.`,
    };
  }
  return null; // draft → active etc.: nobody has joined yet
}

/**
 * The promoter's message for a commission record's status change.
 * @param {string | undefined} from Status before (undefined on create).
 * @param {FirebaseFirestore.DocumentData} a The attribution after.
 * @return {Message | null} What to tell the promoter.
 */
export function attributionMessage(from: string | undefined, a: FirebaseFirestore.DocumentData): Message | null {
  const to = a.status;
  if (!to || from === to) return null;
  const amount = naira(Number(a.commissionAmount) || 0);
  const code = a.code ? ` with your code ${a.code}` : "";
  if (to === "pending") {
    return {title: "You made a sale! 🎉", body: `Someone paid for an order${code}. ${amount} commission is pending until it's delivered.`};
  }
  if (to === "paid") return {title: "Commission paid 💰", body: `${amount} commission${code} is now in your wallet.`};
  if (to === "reversed") {
    // Only tell them if they'd been told it counted.
    if (from !== "pending" && from !== "held" && from !== "paid") return null;
    const back = Number(a.clawedBack) || 0;
    return {
      title: "Commission reversed",
      body: back > 0 ?
        `An order${code} was refunded, so ${naira(back)} commission was taken back.` :
        `An order${code} was cancelled or refunded, so its ${amount} commission won't be paid.`,
    };
  }
  return null; // awaiting_payment, held: nothing new for the promoter
}

/**
 * @param {string} userId Recipient.
 * @param {Message} m What to say.
 * @param {string} type Notification type.
 * @param {string} link In-app link.
 * @return {Promise<void>} Never rejects.
 */
export async function notify(userId: string, m: Message, type: string, link: string): Promise<void> {
  await sendInAppNotificationAndPush(userId, {...m, category: "system", type, link})
    .catch((e) => logger.warn(`Promo notification ${type} to ${userId} failed:`, e));
}

/**
 * Tell every active member of a campaign.
 * @param {string} campaignId The campaign.
 * @param {Message} m What to say.
 * @param {string} type Notification type.
 * @param {object} [email] Also email them, with this subject.
 * @return {Promise<number>} How many were told.
 */
export async function notifyCampaignMembers(
  campaignId: string, m: Message, type: string, email?: {subject: string; emoji: string}
): Promise<number> {
  try {
    const members = await db().collection("promo_campaigns").doc(campaignId).collection("members")
      .where("status", "==", "active").get();
    await Promise.all(members.docs.map(async (d) => {
      await notify(d.id, m, type, PROMOTER_LINK);
      if (email) {
        await sendUserEmail(d.id, {
          subject: email.subject, title: m.title, emoji: email.emoji, paragraphs: [m.body],
          cta: {label: "Open your promoter dashboard", path: PROMOTER_LINK, app: "user"},
        });
      }
    }));
    return members.size;
  } catch (e) {
    logger.warn(`Notifying members of campaign ${campaignId} failed:`, e);
    return 0;
  }
}

/**
 * Tell the promoter when one of their orders' commission moves: a sale made
 * (pending), paid into their wallet, or reversed by a refund. Checkout and
 * settlement write promo_attributions/{orderId} in their own transactions, so
 * this one trigger covers every path (wallet, card, refunds, hold releases).
 */
export const onPromoAttributionWritten = onDocumentWritten(
  {document: "promo_attributions/{orderId}", region: "us-central1"},
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!after?.promoterId) return;
    const m = attributionMessage(before?.status, after);
    if (m) await notify(String(after.promoterId), m, `promo_commission_${after.status}`, PROMOTER_LINK);
  }
);
