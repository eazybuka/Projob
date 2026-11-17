import { test, expect, type Page } from "@playwright/test";
import { account, signIn } from "./accounts";
import { db, eventually } from "./db";

// J-14 (seller + admin), on production with Paystack TEST keys (your decision 2026-11-17: no real
// money moves). The QA seller withdraws ₦1,000 from their wallet:
//   1. refusals: below ₦1,000, and a bank account whose name doesn't match the registered name;
//   2. a first withdrawal goes to an admin (never paid automatically), money held in transit;
//   3. the QA admin approves it in Treasury → Provider Payouts; Paystack's test transfer completes
//      and only then is it marked paid.
// Uses Paystack's test bank (code 001), which getNigerianBanks offers only with a test key: test
// mode allows just 3 lookups of real bank accounts a day. Withdrawals must go to an account in the
// registered name, so the QA seller takes the name the test account resolves to for the run and
// gets "QA Seller" back afterwards. After BUG-059's fix that rename needs an admin (the name is
// locked once KYC is approved), so run this before deploying the fix, or rename through the admin.
const BANK = "Test Bank (Paystack test mode)";
const ACCOUNT = "0000000000";

async function setName(page: Page, first: string, last: string) {
  await page.goto("/settings");
  await page.getByRole("tab", { name: "Profile Information" }).click();
  await page.getByPlaceholder("Input First Name..").fill(first);
  await page.getByPlaceholder("Input Last Name..").fill(last);
  await page.getByRole("button", { name: "Save Changes" }).click();
  await eventually(async () => {
    const u = (await db().collection("users").doc("qa-seller").get()).data();
    return u?.firstName === first && u?.lastName === last ? u : null;
  }, `the name ${first} ${last} saved`);
}

/** Fill the form for `amount`; returns the account name Paystack resolved. */
async function fillWithdrawal(page: Page, amount: string): Promise<string> {
  await page.goto("/wallet/withdraw-funds");
  await page.getByRole("combobox").last().click();
  await page.getByRole("option", { name: BANK, exact: true }).click();
  await page.getByPlaceholder("0123456789").fill(ACCOUNT);
  await page.getByRole("button", { name: /Verify Name/ }).click();
  const verified = page.locator("[data-sonner-toast]").filter({ hasText: /Account verified/ });
  await expect(verified).toBeVisible({ timeout: 45_000 });
  const name = (await verified.innerText()).replace(/^[\s\S]*Account verified:\s*/, "").trim();
  await page.getByPlaceholder("e.g. 25000").fill(amount);
  return name;
}

const walletKobo = async () => Number((await db().collection("ledger_accounts").doc("user:qa-seller:wallet").get()).data()?.balanceKobo) || 0;

test("J-14: the seller withdraws ₦1,000; the first withdrawal waits for an admin, then Paystack pays it", async ({ page, browser }) => {
  test.setTimeout(10 * 60_000);
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  const startKobo = await walletKobo();
  expect(startKobo, "the QA seller has at least ₦1,000 to withdraw").toBeGreaterThanOrEqual(100_000);

  // 1. Refusals. Below the minimum: the form won't submit it.
  const resolvedName = await fillWithdrawal(page, "500");
  await expect(page.getByRole("button", { name: /Confirm Withdrawal of ₦500/ })).toBeDisabled();
  // An account in someone else's name: the server refuses it.
  await page.getByPlaceholder("e.g. 25000").fill("1000");
  await page.getByRole("button", { name: /Confirm Withdrawal of ₦1,000/ }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: /does not match your registered name/ })).toBeVisible({ timeout: 45_000 });
  expect(await walletKobo()).toBe(startKobo);

  const before = new Set((await db().collection("withdrawals").where("userId", "==", "qa-seller").get()).docs.map((d) => d.id));
  try {
    // 2. Matching name: a first withdrawal goes to an admin, the money moves to "in transit".
    const words = resolvedName.split(/\s+/).filter((w) => w.length > 1);
    const [first, last] = [words[0], words[words.length - 1]].map((w) => w[0] + w.slice(1).toLowerCase());
    await setName(page, first, last);
    await fillWithdrawal(page, "1000");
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
    await setName(page, "QA", "Seller");
  }
});
