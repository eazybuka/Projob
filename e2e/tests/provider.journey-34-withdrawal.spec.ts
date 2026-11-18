import { test, expect, type Page } from "@playwright/test";
import { account, signIn } from "./accounts";
import { db, eventually } from "./db";

// J-14 (seller + admin), on production with Paystack TEST keys (your decision 2026-11-17: no real
// money moves). The QA seller withdraws ₦1,000 from their wallet:
//   1. refusals: below ₦1,000, and a bank account whose name doesn't match the registered name;
//   2. a first withdrawal goes to an admin (never paid automatically), money held in transit;
//   3. the QA admin approves it in Treasury → Provider Payouts; Paystack's test transfer completes
//      and only then is it marked paid.
// Paystack test mode allows just 3 lookups of real bank accounts a day, and its test bank (code
// 001, which getNigerianBanks offers only with a test key) resolves without limit but can't be a
// transfer recipient. So: the refusals use the test bank and run any time; the paid path needs a
// real bank, uses exactly the day's 3 lookups (page check, server check, recipient), and runs only
// with J14_PAID=1, once a day. Withdrawals must go to an account in the
// registered name, so the QA seller is given the name the test account resolves to for the run
// (through admin access, as support would: the app locks a verified name, BUG-059) and gets
// "QA Seller" back afterwards.
const TEST_BANK = "Test Bank (Paystack test mode)";
const REAL_BANK = "Access Bank";
const ACCOUNT = "0000000000";

/**
 * Give the QA seller another legal name, as EazyBuka support would: once KYC is approved the name
 * is locked in the app (BUG-059), and only an admin can correct it. Test-data setup, so it uses
 * admin access directly instead of the apps.
 */
async function setName(first: string, last: string) {
  await db().collection("users").doc("qa-seller").update({ firstName: first, lastName: last });
}

/** Fill the form for `amount`; returns the account name Paystack resolved. */
async function fillWithdrawal(page: Page, amount: string, bank: string): Promise<string> {
  await page.goto("/wallet/withdraw-funds");
  await page.getByRole("combobox").last().click();
  await page.getByRole("option", { name: bank, exact: true }).click();
  await page.getByPlaceholder("0123456789").fill(ACCOUNT);
  await page.getByRole("button", { name: /Verify Name/ }).click();
  const verified = page.locator("[data-sonner-toast]").filter({ hasText: /Account verified/ });
  await expect(verified).toBeVisible({ timeout: 45_000 });
  const name = (await verified.innerText()).replace(/^[\s\S]*Account verified:\s*/, "").trim();
  await page.getByPlaceholder("e.g. 25000").fill(amount);
  return name;
}

const walletKobo = async () => Number((await db().collection("ledger_accounts").doc("user:qa-seller:wallet").get()).data()?.balanceKobo) || 0;

test("J-14: withdrawals are refused below ₦1,000 and to an account in someone else's name", async ({ page }) => {
  test.setTimeout(3 * 60_000);
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  const startKobo = await walletKobo();
  // Below the minimum: the form won't submit it.
  await fillWithdrawal(page, "500", TEST_BANK);
  await expect(page.getByRole("button", { name: /Confirm Withdrawal of ₦500/ })).toBeDisabled();
  // An account in someone else's name: the server refuses it, and nothing moves.
  await page.getByPlaceholder("e.g. 25000").fill("1000");
  await page.getByRole("button", { name: /Confirm Withdrawal of ₦1,000/ }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: /can only go to accounts in your payout name/ })).toBeVisible({ timeout: 45_000 });
  expect(await walletKobo()).toBe(startKobo);
});

test("J-14: the seller withdraws ₦1,000; the first withdrawal waits for an admin, then Paystack pays it", async ({ page, browser }) => {
  test.skip(process.env.J14_PAID !== "1", "uses the day's 3 real-bank lookups: run with J14_PAID=1, once a day");
  test.setTimeout(10 * 60_000);
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  const startKobo = await walletKobo();
  expect(startKobo, "the QA seller has at least ₦1,000 to withdraw").toBeGreaterThanOrEqual(100_000);
  const before = new Set((await db().collection("withdrawals").where("userId", "==", "qa-seller").get()).docs.map((d) => d.id));
  try {
    // A first withdrawal goes to an admin, the money moves to "in transit".
    const resolvedName = await fillWithdrawal(page, "1000", REAL_BANK);
    const words = resolvedName.split(/\s+/).filter((w) => w.length > 1);
    const [first, last] = [words[0], words[words.length - 1]].map((w) => w[0] + w.slice(1).toLowerCase());
    await setName(first, last);
    // The page checked the account before the rename; submit as is (the server checks it again).
    await page.getByRole("button", { name: /Confirm Withdrawal of ₦1,000/ }).click();
    await expect(page.locator("[data-sonner-toast]").filter({ hasText: /Withdrawal request submitted/ })).toBeVisible({ timeout: 45_000 });
    const w = await eventually(async () => {
      const q = await db().collection("withdrawals").where("userId", "==", "qa-seller").get();
      return q.docs.find((d) => !before.has(d.id)) ?? null;
    }, "the withdrawal record");
    expect(w.data().status).toBe("pending");
    expect(w.data().autoApproved ?? false).toBe(false);
    expect(await walletKobo()).toBe(startKobo - 100_000);

    // 3. The admin approves it; Paystack's test transfer completes it.
    const a = account("qa-admin");
    const adminCtx = await browser.newContext({ baseURL: "http://localhost:5175" });
    const admin = await adminCtx.newPage();
    await admin.goto("/auth/login");
    await admin.locator('input[type="email"]').first().fill(a.email);
    await admin.locator('input[type="password"]').first().fill(a.password);
    await admin.getByRole("button", { name: /sign in|log in|login/i }).first().click();
    await admin.waitForURL((u) => !/login/.test(u.toString()));
    await admin.goto("/treasury");
    await admin.getByRole("tab", { name: /Provider Payouts/ }).or(admin.getByRole("button", { name: /Provider Payouts/ })).first().click();
    const row = admin.locator("tr, li, div.rounded-xl").filter({ hasText: new RegExp(`${last}|qa-seller`, "i") }).filter({ hasText: /1,000/ }).filter({ has: admin.getByRole("button", { name: "Approve" }) }).first();
    admin.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: "Approve" }).click();
    await expect(admin.locator("[data-sonner-toast]").filter({ hasText: /Approved and sent to Paystack/ })).toBeVisible({ timeout: 60_000 });
    const done = await eventually(async () => {
      const x = (await db().collection("withdrawals").doc(w.id).get()).data()!;
      return ["completed", "failed", "reversed", "transfer_error", "awaiting_otp"].includes(x.status) ? x : null;
    }, "Paystack to settle the test transfer", 5 * 60_000);
    expect(done.status).toBe("completed");
    expect(await walletKobo()).toBe(startKobo - 100_000);
    await admin.screenshot({ path: "e2e/test-results/journey-34-payouts.png", fullPage: true });
    await adminCtx.close();
  } finally {
    // Back to the QA seller's own name (before BUG-059's fix locks it).
    await setName("QA", "Seller");
  }
});
