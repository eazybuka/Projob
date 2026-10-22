// =============================================================================
// ADJUSTMENTS — the only way an admin moves money by hand, and it takes two.
//
//   propose   one admin writes a balanced journal with a reason; nothing moves
//   approve   a DIFFERENT admin approves it: the journal posts (actor = the
//             approver, refs name both), wallets the apps show move with it
//   reject    either admin cancels a proposal that hasn't posted
//
// Only platform accounts and user wallets can be adjusted. Provider pending
// balances follow holds, so they are corrected through the hold, not here.
//
// Two modes:
//   move         the ledger and the balance the apps show move together
//   ledger_only  repair: the ledger catches up with a balance the apps already
//                show (e.g. money credited by older code that skipped the
//                ledger); the displayed balance is left alone
// =============================================================================

import {FieldValue, Firestore} from "firebase-admin/firestore";
import {JournalEntry, describeAccount, validateJournal} from "./ledger/index.js";
import {WalletLeg, moveMoney} from "./wallets.js";

export const LEDGER_ADJUSTMENTS = "ledger_adjustments";

export type AdjustmentMode = "move" | "ledger_only";

export interface AdjustmentProposal {
  /** One line shown in the ledger viewer. */
  description: string;
  /** Why the books need correcting; kept on the journal. */
  reason: string;
  entries: JournalEntry[];
  /** Defaults to "move". */
  mode?: AdjustmentMode;
}

/**
 * @param {unknown} mode A proposal's mode.
 * @return {AdjustmentMode} The mode, or throws if it isn't one.
 */
function checkMode(mode: unknown): AdjustmentMode {
  if (mode === undefined || mode === null || mode === "move") return "move";
  if (mode === "ledger_only") return "ledger_only";
  throw new Error(`Unknown adjustment mode '${String(mode)}'`);
}

/**
 * Check a proposal and normalise its entries, or throw saying what's wrong.
 * @param {string} adjustmentId The adjustment.
 * @param {AdjustmentProposal} proposal The proposal.
 * @return {JournalEntry[]} The entries, amounts as numbers.
 */
function checkProposal(adjustmentId: string, proposal: AdjustmentProposal): JournalEntry[] {
  const description = String(proposal.description || "").trim();
  const reason = String(proposal.reason || "").trim();
  if (description.length < 5) throw new Error("Describe the adjustment in a few words");
  if (reason.length < 10) throw new Error("Give the reason for this adjustment (at least 10 characters)");
  if (!Array.isArray(proposal.entries) || proposal.entries.length < 2 || proposal.entries.length > 20) {
    throw new Error("An adjustment needs between 2 and 20 entries");
  }
  const entries = proposal.entries.map((e) => ({
    accountId: String(e?.accountId || ""),
    direction: e?.direction,
    amountKobo: Number(e?.amountKobo),
  })) as JournalEntry[];
  for (const e of entries) {
    if (describeAccount(e.accountId).kind === "provider_pending") {
      throw new Error(`${e.accountId} is a provider's held earnings; correct it through the hold instead`);
    }
  }
  validateJournal({
    journalId: `adjustment:${adjustmentId}`,
    type: "admin_adjustment",
    description,
    reason,
    entries,
    actor: {type: "admin", id: "check"},
  });
  return entries;
}

/**
 * Propose an adjustment. Nothing moves until another admin approves it.
 * @param {Firestore} db The Firestore instance.
 * @param {string} adminUid The proposing admin.
 * @param {AdjustmentProposal} proposal The journal to post.
 * @return {Promise<string>} The adjustment id.
 */
export async function proposeAdjustment(db: Firestore, adminUid: string, proposal: AdjustmentProposal): Promise<string> {
  const ref = db.collection(LEDGER_ADJUSTMENTS).doc();
  const entries = checkProposal(ref.id, proposal);
  const mode = checkMode(proposal.mode);
  await ref.create({
    id: ref.id,
    status: "proposed",
    mode,
    description: String(proposal.description).trim(),
    reason: String(proposal.reason).trim(),
    entries,
    accountIds: [...new Set(entries.map((e) => e.accountId))],
    proposedBy: adminUid,
    proposedAt: FieldValue.serverTimestamp(),
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    journalId: null,
  });
  return ref.id;
}

/**
 * Approve and post an adjustment. The approver must not be the proposer.
 * @param {Firestore} db The Firestore instance.
 * @param {string} adminUid The approving admin.
 * @param {string} adjustmentId The adjustment.
 * @return {Promise<string>} The posted journal id.
 */
export async function approveAdjustment(db: Firestore, adminUid: string, adjustmentId: string): Promise<string> {
  const ref = db.collection(LEDGER_ADJUSTMENTS).doc(adjustmentId);
  const journalId = `adjustment:${adjustmentId}`;
  await db.runTransaction(async (t) => {
    // ---- reads ----
    const adj = (await t.get(ref)).data();
    if (!adj) throw new Error("Adjustment not found");
    if (adj.status !== "proposed") throw new Error(`This adjustment is already ${adj.status}`);
    if (adj.proposedBy === adminUid) throw new Error("A different admin must approve this adjustment");

    const entries = checkProposal(adjustmentId, adj as AdjustmentProposal);
    const ledgerOnly = checkMode(adj.mode) === "ledger_only";
    const deltas = new Map<string, number>();
    for (const e of entries) {
      const info = describeAccount(e.accountId);
      if (info.kind !== "user_wallet" || !info.ownerId) continue;
      const signed = e.direction === "credit" ? e.amountKobo : -e.amountKobo;
      deltas.set(info.ownerId, (deltas.get(info.ownerId) || 0) + signed);
    }
    const wallets: WalletLeg[] = [...deltas].filter(([, kobo]) => kobo !== 0).map(([uid, kobo]) => ({
      uid,
      balanceDelta: kobo / 100,
      record: {type: "adjustment", title: "Balance adjustment", description: String(adj.description), adjustmentId},
    }));

    await moveMoney(db, t, {
      journalId,
      type: "admin_adjustment",
      description: String(adj.description),
      reason: String(adj.reason),
      entries,
      actor: {type: "admin", id: adminUid},
      refs: {adjustmentId, proposedBy: String(adj.proposedBy), approvedBy: adminUid, ...(ledgerOnly ? {mode: "ledger_only"} : {})},
      // ledger_only: the apps already show this money; only the ledger moves.
      wallets: ledgerOnly ? [] : wallets,
    });

    // ---- writes ----
    t.update(ref, {status: "approved", decidedBy: adminUid, decidedAt: FieldValue.serverTimestamp(), journalId});
  });
  return journalId;
}

/**
 * Reject a proposal that hasn't posted.
 * @param {Firestore} db The Firestore instance.
 * @param {string} adminUid The admin rejecting it (the proposer may withdraw their own).
 * @param {string} adjustmentId The adjustment.
 * @param {string} note Why.
 */
export async function rejectAdjustment(db: Firestore, adminUid: string, adjustmentId: string, note: string): Promise<void> {
  const ref = db.collection(LEDGER_ADJUSTMENTS).doc(adjustmentId);
  await db.runTransaction(async (t) => {
    const adj = (await t.get(ref)).data();
    if (!adj) throw new Error("Adjustment not found");
    if (adj.status !== "proposed") throw new Error(`This adjustment is already ${adj.status}`);
    t.update(ref, {status: "rejected", decidedBy: adminUid, decidedAt: FieldValue.serverTimestamp(), decisionNote: String(note || "").trim() || null});
  });
}
