import { test, expect, type Page } from "@playwright/test";
import admin from "firebase-admin";
import { account } from "./accounts";
import { db, eventually } from "./db";

// BUG-069 (NDPA): account deletion on request, end to end on production. A throwaway customer
// requests deletion from Settings (and is signed out); the QA admin sees it in Account deletions
// with nothing outstanding and completes it; the sign-in account is gone and the personal data
// erased, while the request record stays as proof. Emails (acknowledgement, confirmation) go to
// the eazybuka@gmail.com inbox through a plus address.

test.skip(({ isMobile }) => isMobile, "desktop project only");
test.use({ actionTimeout: 30_000 });

const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

test("a customer requests deletion; an admin completes it; the personal data is erased", async ({ page, browser }) => {
  test.setTimeout(6 * 60_000);
  db();
  const stamp = Date.now().toString(36);
  const email = `eazybuka+qa-delete-${stamp}@gmail.com`;
  const password = `QaDelete-${stamp}7`;
  const user = await admin.auth().createUser({ email, password, emailVerified: true, displayName: "QA Delete" });
  const uid = user.uid;
  try {
    await db().collection("users").doc(uid).set({
      uid, email, firstName: "QA", lastName: "Delete", role: "client", phoneNumber: "+2348000000001",
      address: "2 Test Close, Ikeja", createdAt: new Date(),
    });

    // 1. The customer asks, from Settings.
    await page.goto("/sign-in");
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.waitForURL(/dashboard/, { timeout: 30_000 });
    await page.goto("/settings?tab=account");
    await page.getByRole("button", { name: "Delete Account" }).click();
    await expect(page.getByText(/We'll delete your account within 30 days/)).toBeVisible();
    await page.getByLabel("I no longer need this service").check();
    await page.getByRole("button", { name: "Request account deletion" }).click();
    await expect(toast(page, /Deletion requested/)).toBeVisible({ timeout: 30_000 });
    await page.waitForURL(/sign-in/, { timeout: 30_000 });

    const req = await eventually(async () => (await db().collection("account_deletion_requests").doc(uid).get()).data() ?? null, "the deletion request");
    expect(req.status).toBe("pending");
    expect(req.reason).toBe("no_longer_needed");
    const days = (req.respondBy.toMillis() - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);

    // 2. The admin completes it.
    const a = account("qa-admin");
    const ctx = await browser.newContext({ baseURL: "http://localhost:5175" });
    const adminPage = await ctx.newPage();
    await adminPage.goto("/auth/login");
    await adminPage.locator('input[type="email"]').first().fill(a.email);
    await adminPage.locator('input[type="password"]').first().fill(a.password);
    await adminPage.getByRole("button", { name: /sign in|log in|login/i }).first().click();
    await adminPage.waitForURL((u) => !/login/.test(u.toString()));
    await adminPage.goto("/account-deletions");
    const card = adminPage.getByTestId("deletion-request").filter({ hasText: email });
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText(/Nothing outstanding: ready to delete/)).toBeVisible();
    await expect(card.getByText(/Due .*\(30 days left\)|Due .*\(29 days left\)/)).toBeVisible();
    adminPage.once("dialog", (d) => d.accept());
    await card.getByRole("button", { name: /Delete account/ }).click();
    await expect(adminPage.getByText(/Account deleted; the person has been emailed/)).toBeVisible({ timeout: 60_000 });
    await ctx.close();

    // 3. Gone and erased; the request stays as the record.
    await expect.poll(async () => (await admin.auth().getUser(uid).then(() => "exists").catch((e) => e.code)), { timeout: 30_000 }).toBe("auth/user-not-found");
    const profile = (await db().collection("users").doc(uid).get()).data() || {};
    expect(profile.deleted).toBe(true);
    for (const f of ["email", "phoneNumber", "address"]) expect(profile[f], f).toBeUndefined();
    const done = (await db().collection("account_deletion_requests").doc(uid).get()).data();
    expect(done?.status).toBe("completed");
    expect(done?.email).toBeNull();
    // Signing in no longer works.
    await page.goto("/sign-in");
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(toast(page, /Incorrect email or password/)).toBeVisible({ timeout: 20_000 });
  } finally {
    // If anything above failed, don't leave the throwaway account behind.
    await admin.auth().deleteUser(uid).catch(() => undefined);
    const req = await db().collection("account_deletion_requests").doc(uid).get();
    if (req.exists && req.data()?.status !== "completed") await req.ref.delete();
    const prof = await db().collection("users").doc(uid).get();
    if (prof.exists && !prof.data()?.deleted) await prof.ref.delete();
  }
});
