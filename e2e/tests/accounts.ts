// QA account credentials written by functions/scripts/qa-accounts.cjs (git-ignored).
import { readFileSync } from "fs";
import { join } from "path";
import type { Page } from "@playwright/test";

export interface QaAccount { uid: string; email: string; password: string; role: string }

/** @param uid e.g. "qa-customer" */
export function account(uid: string): QaAccount {
  let data: { accounts: QaAccount[] };
  try {
    data = JSON.parse(readFileSync(join(__dirname, "..", ".qa-accounts.json"), "utf8"));
  } catch {
    throw new Error("No e2e/.qa-accounts.json: run `node functions/scripts/qa-accounts.cjs create` first.");
  }
  const found = data.accounts.find((a) => a.uid === uid);
  if (!found) throw new Error(`No QA account ${uid}`);
  return found;
}

/** Sign in through the app's own email/password form. */
export async function signIn(page: Page, uid: string, path = "/sign-in") {
  const a = account(uid);
  await page.goto(path);
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: /sign in/i }).first().click();
}
