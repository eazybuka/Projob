import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-03 (end) / LED-03 / PR-08: the buyer confirms delivery; escrow is released into the
// seller's 48-hour hold, less the promoter's commission, which goes into its own hold.
test("J-03: the buyer confirms delivery and the money moves to the holds", async ({ page }) => {
  const orderId = need("orderId");
  const orderRef = db().collection("product_orders").doc(orderId);
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/order/product/${orderId}`);
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Confirm Delivery & Release Payment" }).click();
  // Some versions ask again in an in-page dialog.
  const confirmAgain = page.getByRole("dialog").getByRole("button", { name: /confirm|release|yes/i });
  if (await confirmAgain.count()) await confirmAgain.first().click();

  const order = await eventually(async () => {
    const o = (await orderRef.get()).data();
    return o && ["released", "escrow_released", "settled", "completed"].some((s) => [o.paymentStatus, o.deliveryStatus, o.escrowStatus].includes(s)) ? o : null;
  }, "escrow released", 60_000);
  // 4,750 less the 475 commission: marketplace orders carry no platform fee (a business question for launch).
  expect(order.payoutAmount).toBe(4275);

  const holds = await eventually(async () => {
    const snap = await db().collection("earning_holds").where("orderId", "==", orderId).get();
    return snap.size >= 2 ? snap.docs.map((d) => d.data()) : null;
  }, "the seller's and promoter's holds", 60_000);
  const seller = holds.find((h) => h.holderType !== "promoter");
  const promoter = holds.find((h) => h.holderType === "promoter");
  expect([seller?.providerId, seller?.status]).toEqual(["qa-seller", "held"]);
  expect([promoter?.providerId, promoter?.amount, promoter?.status]).toEqual(["qa-promoter", 475, "held"]);
  expect((await db().collection("promo_attributions").doc(orderId).get()).data()?.status).toBe("held");
  await page.screenshot({ path: "e2e/test-results/journey-5-delivered.png", fullPage: true });
});
