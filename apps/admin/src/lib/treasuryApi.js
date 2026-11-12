// Treasury calls: every figure comes from the ledger through admin-only Cloud
// Functions (functions/src/payments/treasury.ts, reconciliation.ts,
// adjustments.ts). Lists that change while an admin watches (exceptions,
// adjustments, withdrawals) are live Firestore listeners; admins can read
// those collections but only the functions can write them.
import { httpsCallable } from "firebase/functions";
import { collection, limit, onSnapshot, orderBy, query, where } from "firebase/firestore";
import { db, functions } from "../config/firebase";

const call = async (name, data = {}) => (await httpsCallable(functions, name)(data)).data;

export const fetchTreasuryOverview = () => call("getTreasuryOverview");
export const fetchLedgerEntries = ({ accountId, ownerId, limit: size = 25, startAfter } = {}) =>
    call("getLedgerEntries", { accountId, ownerId, limit: size, startAfter });
export const runReconciliationNow = () => call("runLedgerReconciliationNow");
// Fills the search/matching index fields on existing experts, providers and products
// and rebuilds the expert directory stats (functions/src/index-maintenance.ts).
// Can take a few minutes on a large catalogue, hence the long timeout.
export const runIndexBackfill = async () =>
    (await httpsCallable(functions, "runIndexBackfill", { timeout: 540_000 })({})).data;
export const resolveLedgerException = (exceptionId, resolution) => call("resolveLedgerException", { exceptionId, resolution });
export const proposeAdjustment = (proposal) => call("proposeLedgerAdjustment", proposal);
export const approveAdjustment = (adjustmentId) => call("approveLedgerAdjustment", { adjustmentId });
export const rejectAdjustment = (adjustmentId, note) => call("rejectLedgerAdjustment", { adjustmentId, note });

/**
 * Listen to a query; returns the unsubscribe function.
 * @param {import("firebase/firestore").Query} q The query.
 * @param {(rows: object[]) => void} onRows Called with the documents (id included).
 * @param {(err: Error) => void} onError Called if the listener fails.
 */
const listen = (q, onRows, onError) =>
    onSnapshot(q, (snap) => onRows(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), onError);

export const watchExceptions = (status, onRows, onError) =>
    listen(query(collection(db, "ledger_exceptions"), where("status", "==", status), orderBy("lastSeenAt", "desc"), limit(100)), onRows, onError);

export const watchAdjustments = (status, onRows, onError) =>
    listen(query(collection(db, "ledger_adjustments"), where("status", "==", status), orderBy("proposedAt", "desc"), limit(50)), onRows, onError);

export const watchWithdrawals = (statuses, onRows, onError) =>
    listen(query(collection(db, "withdrawals"), where("status", "in", statuses), limit(100)), onRows, onError);
