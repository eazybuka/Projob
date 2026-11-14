import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-03 (seller side): the seller accepts the paid order and gets it ready for the buyer.
test("J-03: the seller accepts and dispatches the order", async ({ page }) => {
  const orderId = need("orderId");
  const order = (await db().collection("product_orders").doc(orderId).get()).data()!;
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  await page.goto("/marketplace/orders");
  // The order's own card: the nearest container with its Message Buyer button.
  const card = page.getByRole("heading", { name: `Order #${order.orderNumber}` })
    .locator("xpath=ancestor::*[.//button[normalize-space()='Message Buyer']][1]");
  const status = async () => (await db().collection("product_orders").doc(orderId).get()).data()?.deliveryStatus;
  if ((await status()) === "order_placed") {
    await card.getByRole("button", { name: "Accept & Prepare Items" }).click();
    await eventually(async () => (await status()) === "confirmed", "the order confirmed");
  }
  await expect(card.getByRole("button", { name: "Dispatch Order" })).toBeVisible();
  await card.getByRole("button", { name: "Dispatch Order" }).click();
  const dialog = page.getByRole("dialog", { name: "Dispatch Package" });
  await dialog.getByRole("textbox", { name: /Rider Phone/ }).fill("08000000001");
  await dialog.getByRole("textbox", { name: /Dispatch Notes/ }).fill("QA test dispatch");
  await dialog.getByRole("button", { name: "Confirm Dispatch & Notify Buyer" }).click();
  await eventually(async () => (await status()) === "dispatched", "the order dispatched");
  await page.screenshot({ path: "e2e/test-results/journey-4-dispatched.png" });
});
