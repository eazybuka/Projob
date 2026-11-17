import { test, expect, type Page } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-12 (seller): edits the product journey 1 listed, changes price and stock from the list,
// unpublishes it, publishes it again, then deletes it. A second customer checks the shop side
// in another window: what search shows, what the product page offers, and that a draft can't
// be bought. Run journey 1 first (`-g "lists a product"` is enough).
const product = async (id: string) => (await db().collection("products").doc(id).get()).data();

test("J-12: the seller edits, unpublishes, republishes and deletes a product", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const productId = need("productId");
  const title = need("productTitle");
  const edited = title.replace("QA Product", "QA Product edited");

  // The buyer's window (user app).
  const buyerContext = await browser.newContext({ baseURL: "http://localhost:5173" });
  const buyer = await buyerContext.newPage();
  await signIn(buyer, "qa-customer-2");
  await buyer.waitForURL(/dashboard/);
  const searchFor = async (p: Page, words: string) => {
    await p.goto(`/marketplace/search?q=${encodeURIComponent(words)}`);
    // Firestore keeps a connection open, so "network idle" never comes: give the results time.
    await p.waitForTimeout(5_000);
  };

  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);

  // 1. Full edit: title and price.
  await page.goto(`/marketplace/products/${productId}/edit`);
  const titleBox = page.getByPlaceholder("e.g. Bosch Professional 18V Cordless Hammer Drill Kit");
  await expect(titleBox).toHaveValue(title, { timeout: 30_000 });
  await titleBox.fill(edited);
  await page.locator('input[type="number"]').nth(0).fill("6000");
  await page.getByRole("button", { name: "Save Changes" }).click();
  await eventually(async () => {
    const p = await product(productId);
    return p?.title === edited && p?.price === 6000 ? p : null;
  }, "the edit saved");
  await buyer.goto(`/marketplace/product/${productId}`);
  await expect(buyer.getByText(edited).first()).toBeVisible({ timeout: 30_000 });
  await expect(buyer.getByText(/6,000/).first()).toBeVisible();

  // 2. Quick edit from the list: stock 0 makes it out of stock, stock 5 makes it active again.
  const row = () => page.getByRole("row").filter({ hasText: edited });
  const quickEdit = async (stock: string) => {
    await page.goto("/marketplace/products");
    await row().getByRole("button", { name: "Quick edit stock and price" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("input").last().fill(stock);
    await dialog.getByRole("button", { name: "Save Changes" }).click();
    await expect(dialog).toBeHidden({ timeout: 15_000 });
  };
  await quickEdit("0");
  await eventually(async () => ((await product(productId))?.status === "out_of_stock") || null, "out of stock");
  await buyer.goto(`/marketplace/product/${productId}`);
  await expect(buyer.getByText("Out of stock").first()).toBeVisible({ timeout: 30_000 });
  await expect(buyer.getByRole("button", { name: "Buy Now" })).toBeDisabled();
  await quickEdit("5");
  await eventually(async () => {
    const p = await product(productId);
    return p?.status === "active" && p?.stock === 5 ? p : null;
  }, "back in stock");

  // 3. Unpublish: the status badge toggles active → draft.
  await page.goto("/marketplace/products");
  await row().getByTitle("Click to toggle status").click();
  await eventually(async () => ((await product(productId))?.status === "draft") || null, "unpublished");
  // (The search words are echoed in the box and heading, so count the results instead.)
  await searchFor(buyer, edited);
  await expect(buyer.getByText(/Showing 0 products/)).toBeVisible({ timeout: 30_000 });
  // Someone with the old link: the page opens but doesn't offer it for sale.
  await buyer.goto(`/marketplace/product/${productId}`);
  await buyer.waitForTimeout(5_000);
  await buyer.screenshot({ path: "e2e/test-results/journey-25-draft-buyer-view.png", fullPage: true });
  // Before BUG-044 it offered Buy Now and only checkout refused ("not available for purchase").
  await expect(buyer.getByText("This product isn't available right now")).toBeVisible();
  await expect(buyer.getByRole("button", { name: "Buy Now" })).toBeDisabled();
  await expect(buyer.getByRole("button", { name: "Add to Cart", exact: true }).first()).toBeDisabled(); // the related-product cards have their own

  // 4. Publish again: findable and buyable.
  await page.goto("/marketplace/products");
  await row().getByTitle("Click to toggle status").click();
  await eventually(async () => ((await product(productId))?.status === "active") || null, "published again");
  await searchFor(buyer, edited);
  await expect(buyer.getByText(/Showing 1 product/)).toBeVisible({ timeout: 30_000 });

  // 5. Delete (cleans up the test product).
  page.once("dialog", (d) => d.accept());
  await row().getByRole("button", { name: "Delete product" }).click();
  await eventually(async () => ((await product(productId)) ? null : true), "deleted");
  await buyerContext.close();
});
