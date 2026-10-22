// Rate limit and admin alert tests. Run with `npm run test:ledger`
// (Firestore emulator only).
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {initializeApp} from "firebase-admin/app";
import {Firestore, getFirestore} from "firebase-admin/firestore";
import {LedgerError, PLATFORM_ACCOUNTS, postJournal, userWalletAccount} from "../src/payments/ledger/index.js";
import {ADMIN_ALERTS, raiseAlert} from "../src/payments/alerts.js";
import {RATE_RULES, RateLimitError, enforceRateLimit} from "../src/payments/rate-limit.js";

const PROJECT_ID = "demo-easybuka-hardening";
let db: Firestore;

/**
 * @param {string} kind An alert kind.
 * @return {Promise<FirebaseFirestore.DocumentData[]>} Every alert of that kind.
 */
async function alerts(kind: string) {
  return (await db.collection(ADMIN_ALERTS).where("kind", "==", kind).get()).docs.map((d) => d.data());
}

before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  if (!host) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  initializeApp({projectId: PROJECT_ID});
  db = getFirestore();
  await fetch(`http://${host}/emulator/v1/projects/${PROJECT_ID}/databases/(default)/documents`, {method: "DELETE"});
});

after(async () => {
  await db?.terminate();
});

describe("rate limits", () => {
  it("allows up to the limit, refuses the next call, and resets with the window", async () => {
    const t0 = Date.UTC(2026, 9, 22, 10, 0, 5);
    for (let i = 0; i < RATE_RULES.withdrawal[0].max; i++) {
      await enforceRateLimit(db, "withdrawal", "u1", t0 + i);
    }
    await assert.rejects(enforceRateLimit(db, "withdrawal", "u1", t0 + 10), (err: unknown) => {
      assert.ok(err instanceof RateLimitError);
      assert.equal(err.retryAfterSeconds, 55);
      return true;
    });
    // Someone else is unaffected; the same account is fine next minute.
    await enforceRateLimit(db, "withdrawal", "u2", t0 + 10);
    await enforceRateLimit(db, "withdrawal", "u1", t0 + 60_000);

    const hit = await alerts("rate_limited");
    assert.equal(hit.length, 1);
    assert.equal(hit[0].key, "withdrawal:u1");
  });

  it("enforces the longer window too, and a refused call doesn't count", async () => {
    const t0 = Date.UTC(2026, 9, 23, 0, 0, 0);
    // 10 withdrawals a day, at most 3 a minute: spread them over minutes.
    for (let i = 0; i < 10; i++) await enforceRateLimit(db, "withdrawal", "u3", t0 + i * 60_000);
    await assert.rejects(enforceRateLimit(db, "withdrawal", "u3", t0 + 11 * 60_000), RateLimitError);
    await assert.rejects(enforceRateLimit(db, "withdrawal", "u3", t0 + 12 * 60_000), RateLimitError);
    const day = (await db.collection("rate_limits").doc("withdrawal:u3:86400").get()).data();
    assert.equal(day?.count, 10);
  });
});

describe("admin alerts", () => {
  it("makes one alert per kind and key per hour, counting repeats", async () => {
    const t0 = Date.UTC(2026, 9, 22, 14, 10);
    const alert = {kind: "webhook_signature" as const, key: "paystack", subject: "Bad signature", message: "Rejected"};
    assert.equal(await raiseAlert(db, alert, t0), true);
    assert.equal(await raiseAlert(db, alert, t0 + 60_000), false);
    assert.equal(await raiseAlert(db, alert, t0 + 3_600_000), true); // next hour: emailed again

    const sent = await alerts("webhook_signature");
    assert.equal(sent.length, 2);
    assert.deepEqual(sent.map((a) => a.count).sort(), [1, 2]);
  });

  it("raises an alert when a journal would push a wallet below zero", async () => {
    await assert.rejects(db.runTransaction((t) => postJournal(db, t, {
      journalId: "test:overdraw",
      type: "wallet_payment",
      description: "Overdraw",
      entries: [
        {accountId: userWalletAccount("broke"), direction: "debit", amountKobo: 500},
        {accountId: PLATFORM_ACCOUNTS.escrow.accountId, direction: "credit", amountKobo: 500},
      ],
      actor: {type: "system", id: "test"},
    })), (err: unknown) => err instanceof LedgerError && err.code === "insufficient_funds");

    const [alert] = await alerts("negative_balance");
    assert.equal(alert.key, userWalletAccount("broke"));
    assert.equal(alert.details.shortKobo, 500);
  });
});
