import { test, expect, type Page } from "@playwright/test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { account } from "./accounts";
import { db } from "./db";
import admin from "firebase-admin";

// J-02, the parts that go through email, on production: email-code sign-up (then sign out and
// back in with the new account), and forgot password (reset link → new password → sign in).
// The code and the link arrive in the eazybuka@gmail.com inbox (plus-addressed test addresses).
// The test writes what it is waiting for to e2e/test-results/inbox/<name>.waiting; whoever
// reads the inbox writes the code or link to <name>.txt. Runs only with J02_EMAIL=1.
// Afterwards the new account is deleted and qa-customer-2's password restored.

test.skip(!process.env.J02_EMAIL, "needs someone reading the inbox: run with J02_EMAIL=1");
test.skip(({ isMobile }) => isMobile, "desktop project only");
// A step that can't happen fails in 30 s instead of waiting out the whole test.
test.use({ actionTimeout: 30_000 });

const INBOX = "e2e/test-results/inbox";
const toast = (page: Page, text: RegExp) => page.locator("[data-sonner-toast]").filter({ hasText: text });

/** Ask for the code or link sent to `address`, and wait (up to 10 min) for the answer. */
async function fromInbox(name: string, address: string, what: string): Promise<string> {
  mkdirSync(INBOX, { recursive: true });
  rmSync(`${INBOX}/${name}.txt`, { force: true });
  writeFileSync(`${INBOX}/${name}.waiting`, `${what} sent to ${address} after ${new Date().toISOString()}\n`);
  const until = Date.now() + 10 * 60_000;
  while (Date.now() < until) {
    if (existsSync(`${INBOX}/${name}.txt`)) {
      rmSync(`${INBOX}/${name}.waiting`, { force: true });
      return readFileSync(`${INBOX}/${name}.txt`, "utf8").trim();
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`nothing from the inbox for ${address} within 10 minutes`);
}

test("email-code sign-up creates the account; sign out and back in with it", async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const stamp = Date.now().toString(36);
  const email = `eazybuka+qa-signup-${stamp}@gmail.com`;
  const password = `QaSignup-${stamp}9`;
  db(); // sets up the admin connection used below
  let uid = "";
  try {
    await page.goto("/sign-up");
    await page.getByPlaceholder("John", { exact: true }).fill("QA");
    await page.getByPlaceholder("Doe", { exact: true }).fill("Signup");
    await page.getByPlaceholder("john@example.com").fill(email);
    await page.getByPlaceholder("At least 8 characters").fill(password);
    await page.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(page.getByText("Check your email")).toBeVisible({ timeout: 30_000 });

    const code = await fromInbox("signup", email, "EazyBuka sign-up code");
    expect(code).toMatch(/^\d{6}$/);
    await page.getByLabel("Digit 1").fill(code);
    const verify = page.getByRole("button", { name: "Verify" });
    if (await verify.isEnabled().catch(() => false)) await verify.click().catch(() => {});
    // Signed straight in: the new account's own dashboard.
    await page.waitForURL(/dashboard/, { timeout: 60_000 });
    await expect(page.getByRole("button", { name: "User menu" })).toContainText("QA Signup", { timeout: 30_000 });

    const user = await admin.auth().getUserByEmail(email);
    uid = user.uid;
    expect(user.emailVerified).toBe(true);
    const profile = (await db().collection("users").doc(uid).get()).data();
    expect([profile?.firstName, profile?.lastName, profile?.email]).toEqual(["QA", "Signup", email]);

    // Sign out, then back in with the new account.
    await page.getByRole("button", { name: "User menu" }).click();
    await page.getByRole("menuitem", { name: "Sign Out" }).click();
    await expect(toast(page, /Signed out/)).toBeVisible({ timeout: 15_000 });
    await page.goto("/sign-in");
    await page.locator('input[type="email"]').first().fill(email);
    await page.locator('input[type="password"]').first().fill(password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.waitForURL(/dashboard/, { timeout: 30_000 });
  } finally {
    // A test account: remove it again.
    if (!uid) uid = (await admin.auth().getUserByEmail(email).catch(() => null))?.uid || "";
    if (uid) {
      await admin.auth().deleteUser(uid).catch(() => {});
      for (const c of ["users", "services", "wallets", "publicProfiles"]) await db().collection(c).doc(uid).delete().catch(() => {});
    }
  }
});

test("forgot password: the emailed link sets a new password that signs in", async ({ page }) => {
  test.setTimeout(20 * 60_000);
  const a = account("qa-customer-2");
  const newPassword = `QaReset-${Date.now().toString(36)}7`;
  db(); // sets up the admin connection used below
  try {
    await page.goto("/forgot-password");
    await page.getByPlaceholder("name@example.com").fill(a.email);
    await page.locator('button[type="submit"]').click();
    await expect(toast(page, /a reset link has been dispatched/i)).toBeVisible({ timeout: 30_000 });

    const link = await fromInbox("reset", a.email, "EazyBuka password reset link");
    expect(link).toMatch(/^https:\/\//);
    await page.goto(link);
    const field = page.locator('input[type="password"]').first();
    await expect(field).toBeVisible({ timeout: 30_000 });
    await field.fill(newPassword);
    await page.getByRole("button", { name: /save|reset|submit|continue/i }).first().click();
    await expect(page.getByText(/password (has been )?changed|you can now sign in/i).first()).toBeVisible({ timeout: 30_000 });

    // The old password no longer works; the new one does.
    await page.goto("/sign-in");
    await page.locator('input[type="email"]').first().fill(a.email);
    await page.locator('input[type="password"]').first().fill(a.password);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await expect(toast(page, /Incorrect email or password/)).toBeVisible({ timeout: 20_000 });
    await page.locator('input[type="password"]').first().fill(newPassword);
    await page.getByRole("button", { name: "Sign In", exact: true }).click();
    await page.waitForURL(/dashboard/, { timeout: 30_000 });
  } finally {
    // Back to the password the other tests use.
    const user = await admin.auth().getUserByEmail(a.email);
    await admin.auth().updateUser(user.uid, { password: a.password });
  }
});
