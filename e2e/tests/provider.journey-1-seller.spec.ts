import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { saveState } from "./state";

// J-12 (seller lists a product) and the seller half of J-13 (an open promoter campaign).
test.describe.serial("seller: product and promoter campaign", () => {
  const run = `${Date.now()}`.slice(-6);
  const title = `QA Product ${run} (test, do not buy)`;

  test.beforeEach(async ({ page }) => {
    await signIn(page, "qa-seller", "/");
    await page.waitForURL(/dashboard/);
  });

  test("J-12: the seller lists a product", async ({ page }) => {
    await page.goto("/marketplace/products/new");
    await page.getByPlaceholder("e.g. Bosch Professional 18V Cordless Hammer Drill Kit").fill(title);
    await page.getByPlaceholder("e.g. Bosch, Fluke, Mastercraft").fill("QA Brand");
    const numbers = page.locator('input[type="number"]');
    await numbers.nth(0).fill("5000"); // price
    await numbers.nth(2).fill("10"); // stock
    page.once("dialog", (d) => d.accept("https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600"));
    await page.getByRole("button", { name: "+ Add Image by URL" }).click();
    await page.getByPlaceholder(/Describe condition/).fill("QA test listing used by automated tests. Not for sale.");
    await page.getByPlaceholder(/drill, cordless/).fill("qa, test");
    await page.getByPlaceholder("Shop number, plaza name, street, city").fill("QA Plaza, 1 Test Street, Ikeja");
    await page.getByRole("button", { name: "Publish Product" }).click();

    const product = await eventually(async () => {
      const snap = await db().collection("products").where("providerId", "==", "qa-seller").where("title", "==", title).get();
      return snap.empty ? null : snap.docs[0];
    }, "the product in Firestore");
    const p = product.data();
    expect([p.price, p.stock, p.status]).toEqual([5000, 10, "active"]);
    expect(p.providerVerified ?? true).toBeTruthy();
    saveState({ productId: product.id, productTitle: title });
    await page.screenshot({ path: "e2e/test-results/journey-1-product-published.png", fullPage: true });
  });

  test("J-13: the seller starts an open campaign: 10% commission, 5% off for buyers", async ({ page }) => {
    await page.goto("/marketplace/promoters");
    await page.getByRole("button", { name: "New campaign" }).click();
    await page.getByPlaceholder("e.g. Festive sale").fill(`QA Campaign ${run}`);
    const selects = page.locator("main select");
    await selects.nth(0).selectOption({ label: "Any approved promoter" });
    await selects.nth(3).selectOption({ label: "Percentage off" });
    // The discount percentage field appears once a discount type is chosen.
    const discount = page.locator("main input[type='number']").nth(2);
    await discount.fill("5");
    await page.getByRole("button", { name: "Save and start" }).click();

    const campaign = await eventually(async () => {
      const snap = await db().collection("promo_campaigns").where("providerId", "==", "qa-seller").where("title", "==", `QA Campaign ${run}`).get();
      return snap.empty ? null : snap.docs[0];
    }, "the campaign in Firestore");
    const c = campaign.data();
    expect([c.status, c.joinMode, c.commission?.value, c.buyerDiscount?.type, c.buyerDiscount?.value]).toEqual(["active", "open", 10, "percentage", 5]);
    saveState({ campaignId: campaign.id, campaignTitle: `QA Campaign ${run}` });
    await page.screenshot({ path: "e2e/test-results/journey-1-campaign.png", fullPage: true });
  });
});
