import { test, expect, type Page } from "@playwright/test";
import { account, signIn } from "./accounts";
import { db } from "./db";

// Settings in the seller app (Phase 7), on production as qa-expert. Each test puts the account
// back the way it found it: profile change saved and still there after a reload; photo uploaded
// and removed everywhere (BUG-068); bank verified, added and removed; location and password
// updated; Refer & Earn hidden while referrals are off.

test.use({ actionTimeout: 30_000 });
const UID = "qa-expert";
const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

async function restoreUser(before: Record<string, unknown>) {
  const ref = db().collection("users").doc(UID);
  const after = (await ref.get()).data() || {};
  const { FieldValue } = await import("firebase-admin/firestore");
  const patch: Record<string, unknown> = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (key === "updatedAt") continue;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) patch[key] = key in before ? before[key] : FieldValue.delete();
  }
  if (Object.keys(patch).length) await ref.update(patch);
}

async function openTab(page: Page, name: string) {
  await page.goto("/settings");
  await page.getByRole("tab", { name }).click();
}

test.beforeEach(async ({ page }) => {
  await signIn(page, UID, "/");
  await page.waitForURL(/dashboard/);
});

test("profile: a store-name change is saved and still there after a reload", async ({ page }) => {
  const before = (await db().collection("users").doc(UID).get()).data() || {};
  const name = `QA Expert Store ${Date.now().toString(36)}`;
  try {
    await openTab(page, "Profile Information");
    await page.locator("#storeName").fill(name);
    await page.locator('button[type="submit"]').filter({ hasText: /Save/ }).first().click();
    await expect(toast(page, /Profile updated successfully/)).toBeVisible({ timeout: 20_000 });
    await page.reload();
    await page.getByRole("tab", { name: "Profile Information" }).click();
    await expect(page.locator("#storeName")).toHaveValue(name, { timeout: 20_000 });
  } finally {
    await restoreUser(before);
  }
});

test("profile photo: uploads, then is removed everywhere", async ({ page }) => {
  const before = (await db().collection("users").doc(UID).get()).data() || {};
  const { getAuth } = await import("firebase-admin/auth");
  const authBefore = (await getAuth().getUser(UID)).photoURL || null;
  try {
    await openTab(page, "Profile Information");
    await page.locator("#photo-input-provider").setInputFiles({ name: "qa.png", mimeType: "image/png", buffer: PNG });
    await page.getByRole("button", { name: "Save", exact: true }).click(); // the photo's Save ("Upload" is the cover photo's)
    await expect(toast(page, /Profile photo updated successfully/)).toBeVisible({ timeout: 30_000 });
    // The photo's own Remove button appears straight away (it used to need a reload).
    await page.locator("button").filter({ hasText: /^Remove$/ }).filter({ has: page.locator("svg") }).first().click();
    await expect(toast(page, /Profile photo removed/)).toBeVisible({ timeout: 20_000 });
    await expect.poll(async () => (await getAuth().getUser(UID)).photoURL || null, { timeout: 15_000 }).toBeNull();
  } finally {
    await restoreUser(before);
    await getAuth().updateUser(UID, { photoURL: authBefore });
  }
});

test("banks: an account is verified, added and removed", async ({ page }) => {
  const banks = () => db().collection("wallets").doc(UID).collection("bankAccounts").get();
  const startIds = new Set((await banks()).docs.map((d) => d.id));
  try {
    await openTab(page, "Banks");
    await page.getByRole("button", { name: "Add New" }).click();
    await page.getByRole("combobox").last().click();
    await page.getByRole("option", { name: "Test Bank (Paystack test mode)", exact: true }).click();
    await page.getByPlaceholder("Enter 10-digit Account Number").fill("0000000000");
    const add = page.getByRole("button", { name: "Add Bank" });
    await expect(add).toBeEnabled({ timeout: 45_000 }); // only once the account name is verified
    await add.click();
    await expect(toast(page, /Bank account added/)).toBeVisible({ timeout: 20_000 });
    expect((await banks()).docs.filter((d) => !startIds.has(d.id))).toHaveLength(1);
    const row = page.locator("div").filter({ hasText: /Test Bank/ }).filter({ has: page.getByRole("button", { name: /Remove|Delete/ }) }).last();
    await row.getByRole("button", { name: /Remove|Delete/ }).click();
    await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
    await expect(toast(page, /Bank account removed/)).toBeVisible({ timeout: 20_000 });
    expect((await banks()).docs.filter((d) => !startIds.has(d.id))).toHaveLength(0);
  } finally {
    for (const d of (await banks()).docs) if (!startIds.has(d.id)) await d.ref.delete();
  }
});

test("account: location update and password change", async ({ page, context }) => {
  const before = (await db().collection("users").doc(UID).get()).data() || {};
  const a = account(UID);
  const { getAuth } = await import("firebase-admin/auth");
  try {
    await context.grantPermissions(["geolocation"]);
    await context.setGeolocation({ latitude: 6.4281, longitude: 3.4219 });
    await openTab(page, "Account Settings");
    await page.getByText("Update Current Location").click();
    await expect(toast(page, /Location updated successfully/)).toBeVisible({ timeout: 30_000 });

    const temp = `QaTemp-${Date.now().toString(36)}5`;
    const fields = page.getByPlaceholder("******");
    await fields.nth(0).fill(a.password);
    await fields.nth(1).fill(temp);
    await fields.nth(2).fill(temp);
    await page.getByRole("button", { name: "Update Password" }).click();
    await expect(toast(page, /Password changed/)).toBeVisible({ timeout: 30_000 });
  } finally {
    await restoreUser(before);
    await getAuth().updateUser(UID, { password: a.password }); // back to the password the tests use
  }
});

test("Refer & Earn is hidden while referrals are off", async ({ page }) => {
  await page.goto("/settings");
  await expect(page.getByRole("tab", { name: "Profile Information" })).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("tab", { name: /Refer/ })).toHaveCount(0);
});
