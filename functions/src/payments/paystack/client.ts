import axios from "axios";
import {randomBytes} from "crypto";

/** The fields of a Paystack transaction that fulfilment relies on. */
export interface PaystackTransaction {
  reference: string;
  /** "success" | "failed" | "abandoned" | "reversed" | "ongoing" | "pending" | ... */
  status: string;
  /** Amount charged, in kobo. */
  amountKobo: number;
  currency: string;
  /** Paystack's fee on this charge, in kobo (0 if not reported). */
  feesKobo: number;
  paidAt: string | null;
  channel: string | null;
  customerEmail: string | null;
  metadata: Record<string, unknown>;
  /** The untouched `data` object, stored on the payment record for audit. */
  raw: Record<string, unknown>;
}

/** Looks a transaction up by reference. Swappable in tests. */
export type TransactionFetcher = (reference: string) => Promise<PaystackTransaction>;

/**
 * Normalise Paystack's transaction `data` object.
 * @param {any} data `data` from /transaction/verify or a charge.success webhook.
 * @return {PaystackTransaction} The normalised transaction.
 */
export function toPaystackTransaction(data: any): PaystackTransaction {
  let metadata: Record<string, unknown> = {};
  if (data?.metadata && typeof data.metadata === "object") metadata = data.metadata;
  else if (typeof data?.metadata === "string") {
    try {
      metadata = JSON.parse(data.metadata);
    } catch {
      metadata = {};
    }
  }
  return {
    reference: String(data?.reference || ""),
    status: String(data?.status || "unknown"),
    amountKobo: Number(data?.amount) || 0,
    currency: String(data?.currency || "NGN"),
    feesKobo: Math.max(0, Math.round(Number(data?.fees) || 0)),
    paidAt: data?.paid_at || data?.paidAt || null,
    channel: data?.channel || null,
    customerEmail: data?.customer?.email || null,
    metadata,
    raw: data || {},
  };
}

/**
 * Ask Paystack for the authoritative state of a transaction. A webhook body
 * is never trusted on its own: fulfilment always re-reads the transaction
 * from Paystack's API before money moves.
 * @param {string} reference The transaction reference.
 * @return {Promise<PaystackTransaction>} The transaction as Paystack sees it now.
 */
export const fetchPaystackTransaction: TransactionFetcher = async (reference) => {
  const secret = process.env.PAYSTACK_SECRET_KEY || "";
  if (!secret) throw new Error("PAYSTACK_SECRET_KEY is not configured");
  const res = await axios.get(`https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`, {
    headers: {Authorization: `Bearer ${secret}`},
    timeout: 15000,
  });
  if (!res.data?.status || !res.data?.data) {
    throw new Error(res.data?.message || `Paystack could not verify ${reference}`);
  }
  return toPaystackTransaction(res.data.data);
};

/**
 * A server-generated, unguessable payment reference. The prefix is kept
 * because the apps' /payment/callback page routes on it.
 * @param {string} prefix e.g. "topup" or "svc".
 * @return {string} The reference.
 */
export function newPaymentReference(prefix: string): string {
  return `${prefix}_${randomBytes(12).toString("hex")}`;
}
