import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need, saveState } from "./state";

// J-13 (promoter half): the QA promoter joins the seller's open campaign and gets a code.
test("J-13: the promoter joins the open campaign and gets a code", async ({ page }) => {
  const campaignId = need("campaignId");
  const title = need("campaignTitle");
  await signIn(page, "qa-promoter");
  await page.waitForURL(/dashboard/);
  await page.goto("/promote");
  const codeFor = async () => {
    const snap = await db().collection("promo_codes").where("promoterId", "==", "qa-promoter").where("campaignId", "==", campaignId).get();
    return snap.empty ? null : snap.docs[0].id;
  };
  if (!(await codeFor())) {
    await page.getByRole("tab", { name: "Find campaigns" }).click();
    const card = page.getByText(title, { exact: true }).locator("xpath=ancestor::*[.//button[normalize-space()='Join']][1]");
    await card.getByRole("button", { name: "Join" }).click();
  }

  const code = await eventually(async () => {
    const snap = await db().collection("promo_codes").where("promoterId", "==", "qa-promoter").where("campaignId", "==", campaignId).get();
    return snap.empty ? null : snap.docs[0].id;
  }, "the promoter's code");
  expect(code).toMatch(/^QAPROMO-/);
  await page.getByRole("tab", { name: /My codes/ }).click();
  await expect(page.getByText(code).first()).toBeVisible();
  saveState({ promoCode: code });
  await page.screenshot({ path: "e2e/test-results/journey-2-promoter-code.png", fullPage: true });
});
