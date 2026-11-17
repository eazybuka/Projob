import { test, expect } from "@playwright/test";
import { account } from "./accounts";
import { db } from "./db";

// J-17 (admin): the Treasury overview shows what the ledger holds. Every platform account in the
// table, the total in customer and provider wallets, the 48-hour holds and the count of open
// reconciliation alerts are read off the admin's screen and compared with the ledger.
const ACCOUNTS = [
  "platform:paystack_clearing", "platform:escrow", "platform:commission_revenue", "platform:vat_payable",
  "platform:paystack_fees", "platform:payouts_in_transit", "platform:refunds_in_transit", "platform:opening_balance_equity",
];

/** "₦1,234.56" or "-₦1,234.56" → kobo. */
const kobo = (text: string) => {
  const m = text.replace(/\s/g, "").match(/(-?)(?:NGN|₦)?(-?)([\d,]+(?:\.\d{1,2})?)/);
  if (!m) throw new Error(`No amount in "${text}"`);
  return (m[1] || m[2] ? -1 : 1) * Math.round(Number(m[3].replace(/,/g, "")) * 100);
};

/** An account's balance in kobo, sharded or not (as getAccountBalanceKobo reads it). */
async function ledgerKobo(accountId: string) {
  const ref = db().collection("ledger_accounts").doc(accountId);
  const shards = await ref.collection("shards").get();
  if (!shards.empty) return shards.docs.reduce((s, d) => s + (Number(d.data().balanceKobo) || 0), 0);
  return Number((await ref.get()).data()?.balanceKobo) || 0;
}

test("J-17: the Treasury overview matches the ledger", async ({ page }) => {
  test.setTimeout(120_000);
  const a = account("qa-admin");
  await page.goto("/auth/login");
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
  await page.waitForURL((u) => !/login/.test(u.toString()));
  await page.goto("/treasury");
  await expect(page.getByText(/As of /).first()).toBeVisible({ timeout: 60_000 });

  // The accounts table: one row per platform account, the id in one cell and the balance last.
  for (const id of ACCOUNTS) {
    const row = page.getByRole("row").filter({ hasText: id });
    await expect(row, `${id} in the table`).toHaveCount(1);
    const shown = kobo(await row.getByRole("cell").last().innerText());
    expect(shown, `${id} on screen vs ledger`).toBe(await ledgerKobo(id));
  }

  // Wallets and holds, summed over the ledger's user and provider accounts.
  const all = await db().collection("ledger_accounts").get();
  let walletsKobo = 0;
  let providerHeldKobo = 0;
  for (const d of all.docs) {
    if (/^user:.+:wallet$/.test(d.id)) walletsKobo += await ledgerKobo(d.id);
    if (/^provider:.+:pending$/.test(d.id)) providerHeldKobo += await ledgerKobo(d.id);
  }
  const walletsCard = page.getByText("Customer and provider wallets").locator("xpath=ancestor::*[contains(@class,'rounded')][1]");
  expect(kobo(await walletsCard.innerText().then((t) => t.split("Customer and provider wallets")[1]))).toBe(walletsKobo);
  await expect(walletsCard.getByText(/Provider earnings on 48-hour hold/)).toContainText(
    (providerHeldKobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 }));

  // Open alerts from the daily reconciliation.
  const open = (await db().collection("ledger_exceptions").where("status", "==", "open").get()).size;
  await expect(page.getByText(new RegExp(`open exceptions? from the daily check`))).toBeVisible();
  const count = await page.getByText(/open exceptions? from the daily check/).locator("xpath=preceding-sibling::p[1]").innerText();
  expect(Number(count)).toBe(open);
  await page.screenshot({ path: "e2e/test-results/journey-33-treasury.png", fullPage: true });
});
