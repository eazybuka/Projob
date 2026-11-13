// Abuse checks (plan §4.6): guessing sign-up codes, and the limit on paid OCR calls.
// Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, beforeEach, describe, it} from "node:test";
import assert from "node:assert/strict";
import * as crypto from "crypto";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";

const fft = functionsTest();
let db: Firestore;

/**
 * @param {unknown} fn A callable.
 * @param {object} request Its request.
 * @return {Promise<unknown>} The result.
 */
const invoke = (fn: unknown, request: object) => fft.wrap(fn as never)(request as never) as Promise<unknown>;

/**
 * Store a sign-up code the way startEmailSignup does (only a salted hash).
 * @param {string} email The address.
 * @param {string} code The 6-digit code.
 * @return {FirebaseFirestore.DocumentReference} Where it is stored.
 */
async function storeSignupCode(email: string, code: string) {
  const salt = crypto.randomBytes(16).toString("hex");
  const ref = db.collection("emailSignupCodes").doc(crypto.createHash("sha256").update(email).digest("hex"));
  await ref.set({hash: crypto.createHash("sha256").update(`${salt}:${code}`).digest("hex"), salt, attempts: 0, expiresAt: Date.now() + 600_000});
  return ref;
}

/**
 * @param {string} email The address.
 * @param {string} code The code being tried.
 * @return {Promise<unknown>} completeEmailSignup's result.
 */
const complete = (email: string, code: string) => invoke(fns.completeEmailSignup, {
  data: {email, code, password: "Passw0rd123", firstName: "Guess", lastName: "Er", role: "client"},
});

before(() => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
});
after(async () => {
  fft.cleanup();
  await db?.terminate();
});
beforeEach(async () => {
  const counters = await db.collection("rate_limits").get();
  await Promise.all(counters.docs.map((d) => d.ref.delete()));
});

describe("guessing a sign-up code", () => {
  it("five wrong guesses burn the code, so the right one no longer works", async () => {
    const ref = await storeSignupCode("victim1@example.com", "424242");
    for (const guess of ["000000", "111111", "222222", "333333", "444444"]) {
      await assert.rejects(complete("victim1@example.com", guess));
    }
    assert.equal((await ref.get()).exists, false);
    await assert.rejects(complete("victim1@example.com", "424242"), (err: Error) => !/already|created/i.test(err.message));
  });

  it("ten guesses sent at once are counted one by one, not all against a fresh counter", async () => {
    const ref = await storeSignupCode("victim2@example.com", "424242");
    const guesses = Array.from({length: 10}, (_, i) => String(100000 + i));
    const results = await Promise.allSettled(guesses.map((g) => complete("victim2@example.com", g)));
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 0);
    assert.equal((await ref.get()).exists, false, "the code should be gone after five wrong guesses");
    await assert.rejects(complete("victim2@example.com", "424242"));
  });
});

describe("paid OCR calls", () => {
  it("each account gets 10 document scans a minute, then is refused", async () => {
    const asUser = {data: {}, auth: {uid: "ocr_user", token: {}}};
    // Empty input fails validation after the limit check and before Google Vision is called.
    for (let i = 0; i < 10; i++) await assert.rejects(invoke(fns.extractTextFromImage, asUser), (err: Error) => !/limit|too many|exhausted/i.test(err.message));
    await assert.rejects(invoke(fns.extractTextFromImage, asUser), /too many|try again|limit/i);
    await assert.rejects(invoke(fns.extractDateFromDocument, asUser), /too many|try again|limit/i);
  });
});
