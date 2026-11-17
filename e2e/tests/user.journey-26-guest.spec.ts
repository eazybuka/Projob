import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-01 (guest → customer): browse every public page signed out, keep a cart on the device, then
// sign in and find it merged into the account cart. Two devices: the customer already has the
// product in their account cart from a phone, so the merge must add quantity, not a second line.
// The email-code sign-up itself is J-02 (needs a real inbox). Run journey 1 first for a product.
const accountCart = async (productId: string) =>
  (await db().collection("cart").where("userId", "==", "qa-customer-2").where("productId", "==", productId).get()).docs;

test("J-01: a guest browses, keeps a cart, signs in and the cart is merged", async ({ browser }) => {
  test.setTimeout(240_000);
  const productId = need("productId");
  const title = need("productTitle");

  // Phone: signed in, starts from an empty cart (a failed run can leave a line), then one in it.
  const phone = await (await browser.newContext({ baseURL: "http://localhost:5173" })).newPage();
  await signIn(phone, "qa-customer-2");
  await phone.waitForURL(/dashboard/);
  if ((await accountCart(productId)).length) {
    await phone.goto("/cart");
    const remove = phone.getByTitle("Remove item");
    await remove.first().waitFor({ timeout: 30_000 });
    while (await remove.count()) { await remove.first().click(); await phone.waitForTimeout(1_500); }
    await eventually(async () => (await accountCart(productId)).length === 0 || null, "an empty cart to start");
  }
  await phone.goto(`/marketplace/product/${productId}`);
  await phone.getByRole("button", { name: "Add to Cart", exact: true }).first().click();
  await eventually(async () => (await accountCart(productId)).length === 1 || null, "the phone's cart line");
  await phone.context().close();

  // Laptop: a guest. Public pages open without a sign-in wall.
  const laptopContext = await browser.newContext({ baseURL: "http://localhost:5173" });
  const guest = await laptopContext.newPage();
  const errors: string[] = [];
  guest.on("pageerror", (e) => errors.push(e.message));
  for (const [path, text] of [
    ["/dashboard", /EazyBuka/],
    ["/marketplace", /Marketplace|Shop|Products/i],
    ["/events", /Events?/i],
    ["/courses", /Courses?/i],
    ["/field-experts", /Experts?/i],
    ["/providers/qa-seller", /QA Test Store/],
    [`/marketplace/product/${productId}`, new RegExp(title.replace(/[()]/g, "\\$&"))],
  ] as const) {
    await guest.goto(path);
    await expect(guest.getByText(text).filter({ visible: true }).first()).toBeVisible({ timeout: 30_000 });
    expect(guest.url(), `${path} stays public`).not.toMatch(/sign-in/);
  }
  expect(errors, "no uncaught errors on public pages").toEqual([]);

  // The guest adds the product: kept on the device, nothing in the account yet.
  await guest.getByRole("button", { name: "Add to Cart", exact: true }).first().click();
  const deviceCart = () => guest.evaluate(() => JSON.parse(localStorage.getItem("eb.guestCart") || "[]"));
  await expect.poll(async () => (await deviceCart()).length).toBe(1);
  expect((await accountCart(productId))[0].data().quantity).toBe(1);

  // Sign in on the laptop: merged into the account, one line with quantity 2, device cart cleared.
  await signIn(guest, "qa-customer-2");
  await guest.waitForURL(/dashboard/);
  const merged = await eventually(async () => {
    const lines = await accountCart(productId);
    return lines.length === 1 && lines[0].data().quantity === 2 ? lines : null;
  }, "the guest cart merged into the account");
  expect(merged).toHaveLength(1);
  expect(await deviceCart()).toEqual([]);
  await guest.goto("/cart");
  await expect(guest.getByText(title).first()).toBeVisible({ timeout: 30_000 });
  await guest.screenshot({ path: "e2e/test-results/journey-26-merged-cart.png", fullPage: true });

  // Clean up the test cart.
  await guest.getByTitle("Remove item").first().click();
  await eventually(async () => (await accountCart(productId)).length === 0 || null, "the cart emptied");
  await laptopContext.close();
});
