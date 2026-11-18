import { test, expect, type Page } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";

// UI-06: leaving Paystack (Back, or its Close button) and coming back after paying (test mode).
//  - Leaving before paying keeps the cart, and the unpaid checkout isn't listed as an order
//    (BUG-064: the cart used to be emptied before Paystack, and the unpaid order showed as
//    "ORDER PLACED").
//  - After paying, the app confirms once, the paid items leave the cart, and Back from the order
//    doesn't land on the confirmation page again (it used to send the buyer forward again).
// Paystack's checkout page is behind Cloudflare's bot check, which stops the automated phone
// browser, so this runs in the desktop browser only; how Paystack looks on a real phone is part
// of the manual phone checks (UI-02).

test.skip(({ isMobile }) => isMobile, "Paystack's Cloudflare check stops automated phone browsers");

const cartLines = async () => (await db().collection("cart").where("userId", "==", "qa-customer").get()).docs;

async function toPaystack(page: Page): Promise<string> {
  await Promise.all((await cartLines()).map((d) => d.ref.delete()));
  const products = await db().collection("products").where("providerId", "==", "qa-seller").where("status", "==", "active").get();
  const product = products.docs.find((d) => Number(d.data().stock) > 0);
  expect(product, "an active QA product in stock").toBeTruthy();
  await page.goto(`/marketplace/product/${product!.id}`);
  await page.getByRole("button", { name: "Buy Now" }).click();
  await page.waitForURL(/\/cart/);
  await page.getByRole("button", { name: /Checkout Marketplace Products/ }).click();
  await page.waitForURL(/marketplace\/checkout/);
  await page.getByRole("button", { name: /Local Pickup/ }).click();
  await page.getByPlaceholder("Your full name").fill("QA Customer");
  await page.getByPlaceholder("e.g. 08012345678").fill("08000000000");
  await page.getByRole("radio", { name: /Debit Card \/ Bank Transfer/ }).check();
  await page.getByRole("button", { name: /^Pay ₦/ }).click();
  await page.waitForURL(/checkout\.paystack\.com/, { timeout: 60_000 });
  await expect(page.getByText("TEST", { exact: true }).or(page.getByText("Test", { exact: true })).first()).toBeVisible({ timeout: 30_000 });
  return product!.id;
}

test.beforeEach(async ({ page }) => {
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
});
test.afterEach(async () => {
  await Promise.all((await cartLines()).map((d) => d.ref.delete()));
});

for (const how of ["Back", "Close"] as const) {
  test(`leaving Paystack with ${how} before paying keeps the cart, and lists no unpaid order`, async ({ page }) => {
    test.setTimeout(4 * 60_000);
    await toPaystack(page);
    if (how === "Back") await page.goBack();
    else await page.getByRole("button", { name: "Close" }).click();
    await page.waitForURL(/localhost:5173\/marketplace\/checkout/, { timeout: 30_000 });
    await expect(page.getByText("Your Marketplace Cart is Empty")).toHaveCount(0);
    await expect(page.getByRole("button", { name: /^Pay ₦/ })).toBeVisible({ timeout: 20_000 });
    expect(await cartLines()).toHaveLength(1);
    // The unpaid checkout isn't shown as an order.
    const unpaid = await db().collection("product_orders").where("buyerId", "==", "qa-customer").where("paymentStatus", "==", "awaiting_payment").get();
    const latest = unpaid.docs.sort((a, b) => (b.data().createdAt?.toMillis?.() ?? 0) - (a.data().createdAt?.toMillis?.() ?? 0))[0];
    await page.goto("/order");
    await expect(page.getByText("Order Management & Bookings")).toBeVisible();
    await page.waitForTimeout(3000);
    await expect(page.getByText(String(latest.data().orderNumber))).toHaveCount(0);
  });
}

test("after paying, the order is confirmed once, the cart is cleared, and Back doesn't loop", async ({ page }) => {
  test.setTimeout(5 * 60_000);
  await toPaystack(page);
  await page.getByText("Success", { exact: true }).click();
  await page.getByRole("button", { name: /^Pay NGN/ }).click();
  await page.waitForURL(/localhost:5173\/payment\/callback/, { timeout: 90_000 });
  const ref = new URL(page.url()).searchParams.get("reference")!;
  await expect(page.getByText("Payment Successful!")).toBeVisible({ timeout: 60_000 });
  await page.waitForURL(/\/order\/product\//, { timeout: 60_000 });
  await eventually(async () => ((await cartLines()).length === 0 ? true : null), "the paid item removed from the cart");
  const orders = await db().collection("product_orders").where("paymentReference", "==", ref).get();
  expect(orders.docs.map((d) => d.data().paymentStatus)).toEqual(["escrow_held"]);
  // Back from the order goes back past the confirmation page, never to it.
  await page.goBack();
  await page.waitForTimeout(5000);
  expect(page.url()).not.toMatch(/payment\/callback/);
  expect(page.url()).not.toMatch(/\/order\/product\//);
  const again = await db().collection("product_orders").where("paymentReference", "==", ref).get();
  expect(again.size).toBe(1);
});
