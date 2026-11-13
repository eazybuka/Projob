// Who may call what (plan §4.5, AC-04 and AC-06): every callable in index.ts is found
// from its trigger metadata, so a new function is checked without editing this file.
// Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";

const fft = functionsTest();
let db: Firestore;

// Callables meant for people who aren't signed in. They still validate their input.
const PUBLIC = new Set([
  "startEmailSignup", "completeEmailSignup", "sendPasswordResetLink", // sign-up and recovery
  "checkContactAvailability", "checkPhoneOtpRateLimit", // pre-sign-up checks (BUG-004 tracks the first)
  "verifyTicketPayment", // confirms a payment by its reference; returns only the order and event ids
  "getNigerianBanks", // public bank list (calls Paystack, so it isn't invoked here)
  "trackPromoClick", // share-link visits, counted with no buyer data
]);

// Callables only an admin may use.
const ADMIN_ONLY = [
  "adminRefundDeliveredProductOrder", "adminSettleProductOrder", "approveCourse", "rejectCourse", "unpublishCourse",
  "approveLedgerAdjustment", "proposeLedgerAdjustment", "rejectLedgerAdjustment", "resolveLedgerException",
  "approveWithdrawal", "rejectWithdrawal", "getLedgerEntries", "getTreasuryOverview", "runLedgerReconciliationNow",
  "resolveExamGradeDispute", "resolveOrderDispute", "revokeCertificate", "runIndexBackfill", "setPromoterStatus",
];

const AUTH_ERROR = /authenticat|sign(ed)? in|Admin privileges/i;

/**
 * @param {string} name A callable exported from index.ts.
 * @param {object} request The request (data, and auth if signed in).
 * @return {Promise<unknown>} Its result.
 */
function invoke(name: string, request: object): Promise<unknown> {
  return fft.wrap((fns as Record<string, unknown>)[name] as never)(request as never) as Promise<unknown>;
}

const callables = Object.entries(fns)
  .filter(([, f]) => (f as {__endpoint?: {callableTrigger?: unknown}})?.__endpoint?.callableTrigger)
  .map(([name]) => name)
  .sort();

before(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
});
after(async () => {
  fft.cleanup();
  await db?.terminate();
});

describe("who may call what", () => {
  it("finds the callables", () => {
    assert.ok(callables.length >= 85, `only found ${callables.length}`);
    for (const name of [...PUBLIC, ...ADMIN_ONLY]) assert.ok(callables.includes(name), `${name} is no longer a callable`);
  });

  it("every callable refuses someone who isn't signed in, except the public ones", async () => {
    const open: string[] = [];
    for (const name of callables.filter((n) => !PUBLIC.has(n))) {
      try {
        await invoke(name, {data: {}});
        open.push(`${name}: succeeded`);
      } catch (err) {
        const message = String((err as Error).message);
        if (!AUTH_ERROR.test(message)) open.push(`${name}: "${message.slice(0, 80)}"`);
      }
    }
    assert.deepEqual(open, [], "these didn't refuse a signed-out caller for being signed out");
  });

  it("every admin-only callable refuses a signed-in user who isn't an admin", async () => {
    await db.collection("users").doc("qa_member").set({firstName: "Quinn", role: "client"});
    const open: string[] = [];
    for (const name of ADMIN_ONLY) {
      try {
        await invoke(name, {data: {}, auth: {uid: "qa_member", token: {}}});
        open.push(`${name}: succeeded`);
      } catch (err) {
        const message = String((err as Error).message);
        if (!/Admin privileges|admin/i.test(message)) open.push(`${name}: "${message.slice(0, 80)}"`);
      }
    }
    assert.deepEqual(open, [], "these didn't refuse a non-admin");
  });

  it("an admin-only callable also refuses a user who sets an admin-sounding field on their own profile", async () => {
    await db.collection("users").doc("qa_pretender").set({firstName: "Pat", role: "admin", isAdmin: true});
    await assert.rejects(invoke("getTreasuryOverview", {data: {}, auth: {uid: "qa_pretender", token: {}}}), /Admin privileges/);
  });
});
