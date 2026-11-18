import { test, expect, type Page } from "@playwright/test";
import { signIn } from "./accounts";
import { db } from "./db";
import { hold } from "./hold";

// Settings in the customer app (Phase 7: every tab saves, or is hidden), on production as
// qa-customer-2. Each test puts the account back the way it found it.
//  - Profile Information: a change is saved and still there after a reload; the photo uploads and
//    is removed.
//  - Saved Banks: an account (Paystack's test bank) is verified, saved, and removed.
//  - Account & Security: location update, password-reset link (answered in the browser, no
//    email). Sign-out: user.auth.spec. "Delete Account" only signs out (BUG-069).
//  - Refer & Earn is hidden while the referral feature is off.

test.skip(({ isMobile }) => isMobile, "desktop project only");
test.use({ actionTimeout: 30_000 });

const UID = "qa-customer-2";
const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
// A 1×1 PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

/** Puts users/{uid} back as it was (fields changed or added by the test). */
async function restoreUser(before: Record<string, unknown>) {
  const ref = db().collection("users").doc(UID);
  const after = (await ref.get()).data() || {};
  const patch: Record<string, unknown> = {};
  const { FieldValue } = await import("firebase-admin/firestore");
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === "updatedAt") continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) patch[key] = key in before ? before[key] : FieldValue.delete();
  }
  if (Object.keys(patch).length) await ref.update(patch);
}

test.beforeEach(async ({ page }) => {
  await signIn(page, UID);
  await page.waitForURL(/dashboard/);
});

test("profile: a change is saved and still there after a reload", async ({ page }) => {
  const before = (await db().collection("users").doc(UID).get()).data() || {};
  const street = `QA street ${Date.now().toString(36)}`;
  try {
    await page.goto("/settings?tab=profile");
    const address = page.getByPlaceholder("e.g. 14 Admiralty Way, Lekki Phase 1");
    await address.fill(street);
    await page.locator('button[type="submit"]').filter({ hasText: /Save/ }).first().click();
    await expect(toast(page, /Profile updated successfully/)).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await expect(page.getByPlaceholder("e.g. 14 Admiralty Way, Lekki Phase 1")).toHaveValue(street, { timeout: 20_000 });
  } finally {
    await restoreUser(before);
  }
});

test("profile photo: uploads, then is removed", async ({ page }) => {
  const before = (await db().collection("users").doc(UID).get()).data() || {};
  try {
    await page.goto("/settings?tab=profile");
    await page.locator('input[type="file"]').first().setInputFiles({ name: "qa.png", mimeType: "image/png", buffer: PNG });
    const upload = page.getByRole("button", { name: /Upload|Save Photo|Save photo/ });
    if (await upload.isVisible().catch(() => false)) await upload.click();
    await expect(toast(page, /Profile photo updated successfully/)).toBeVisible({ timeout: 30_000 });
    await page.getByRole("button", { name: /Remove/ }).first().click();
    await expect(toast(page, /Profile photo removed/)).toBeVisible({ timeout: 20_000 });
    // Removed everywhere: the profile and the sign-in account (the header avatar reads the latter).
    expect((await db().collection("users").doc(UID).get()).data()?.photoURL || null).toBeNull();
    const { getAuth } = await import("firebase-admin/auth");
    await expect.poll(async () => (await getAuth().getUser(UID)).photoURL || null, { timeout: 15_000 }).toBeNull();
  } finally {
    await restoreUser(before);
    const { getAuth } = await import("firebase-admin/auth");
    await getAuth().updateUser(UID, { photoURL: null });
  }
});

test("banks: an account is verified, saved, and removed", async ({ page }) => {
  const banks = () => db().collection("wallets").doc(UID).collection("bankAccounts").get();
  const startIds = new Set((await banks()).docs.map((d) => d.id));
  try {
    await page.goto("/settings?tab=banks");
    await page.getByRole("button", { name: /Add Bank Account/ }).first().click();
    await page.getByRole("combobox").last().click();
    await page.getByRole("option", { name: "Test Bank (Paystack test mode)", exact: true }).click();
    await page.getByPlaceholder("e.g. 0123456789").fill("0000000000");
    await expect(page.getByText("Verified Account Name")).toBeVisible({ timeout: 45_000 });
    await page.getByRole("button", { name: "Save Bank Account" }).click();
    await expect(toast(page, /Bank account added successfully/)).toBeVisible({ timeout: 20_000 });
    const added = (await banks()).docs.filter((d) => !startIds.has(d.id));
    expect(added).toHaveLength(1);
    await page.reload();
    const row = page.locator("div").filter({ hasText: /Test Bank/ }).filter({ has: page.getByRole("button", { name: /Remove/ }) }).last();
    await expect(row).toBeVisible({ timeout: 20_000 });
    page.once("dialog", (d) => d.accept());
    await row.getByRole("button", { name: /Remove/ }).click();
    const confirm = page.getByRole("alertdialog").getByRole("button", { name: /Remove|Delete|Yes/ });
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await expect(toast(page, /Bank account removed/)).toBeVisible({ timeout: 20_000 });
    expect((await banks()).docs.filter((d) => !startIds.has(d.id))).toHaveLength(0);
  } finally {
    for (const d of (await banks()).docs) if (!startIds.has(d.id)) await d.ref.delete();
  }
});

test("account: location update and password-reset link", async ({ page, context }) => {
  const before = (await db().collection("users").doc(UID).get()).data() || {};
  try {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 6.4281, longitude: 3.4219 }); // Lagos
    await page.goto("/settings?tab=account");
    await page.getByRole("button", { name: /Update Current Location/ }).click();
    await expect(toast(page, /Location coordinates updated successfully/)).toBeVisible({ timeout: 30_000 });
    await expect.poll(async () => (await db().collection("users").doc(UID).get()).data()?.location ?? null, { timeout: 15_000 }).not.toBeNull();

    const held = await hold(page, ["sendPasswordResetLink"]);
    await page.getByRole("button", { name: "Send Reset Link" }).click();
    await expect.poll(() => held.calls.length).toBe(1);
    await held.succeed({ success: true });
    await expect(toast(page, /Password reset link sent/)).toBeVisible({ timeout: 20_000 });

  } finally {
    await restoreUser(before);
  }
});

test("Refer & Earn is hidden while referrals are off", async ({ page }) => {
  await page.goto("/settings?tab=refer");
  await expect(page.getByText("Profile Information").first()).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("tab", { name: /Refer/ })).toHaveCount(0);
  await expect(page.getByText("EazyBuka Referral Program")).toHaveCount(0);
  await page.getByRole("button", { name: "User menu" }).click();
  await expect(page.getByRole("menuitem", { name: /Refer and Earn/ })).toHaveCount(0);
});
