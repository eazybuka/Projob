import { test, expect, type Page } from "@playwright/test";
import { signIn } from "./accounts";

// J-19: on-demand services are paused for launch (`services` flag off in @easybuka/shared).
// Nothing in the user app or the provider app links to them, and old deep links (push
// notifications, emails, bookmarks) land on the dashboard instead of a half-working flow.
const servicesLinks = (page: Page, prefix: string) =>
  page.locator(`a[href^="${prefix}"]`).filter({ visible: true });

async function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  return errors;
}

test("J-19: services are hidden everywhere and old links land on the dashboard", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const errors = await collectErrors(page);

  // Customer: the places that used to lead to services.
  await signIn(page, "qa-customer-2");
  await page.waitForURL(/dashboard/);
  for (const path of ["/dashboard", "/marketplace", "/cart", "/order", "/field-experts"]) {
    await page.goto(path);
    await page.waitForTimeout(2_500);
    await expect(servicesLinks(page, "/services"), `${path} links to services`).toHaveCount(0);
  }
  // The menu (hamburger) too.
  await page.getByRole("button").first().click().catch(() => {});
  await expect(servicesLinks(page, "/services")).toHaveCount(0);

  // Old deep links, signed in.
  for (const path of ["/services", "/services/book-service", "/services/service/x1", "/services/match-result/x1", "/services/payment-summary/x1"]) {
    await page.goto(path);
    await page.waitForURL(/\/dashboard/, { timeout: 20_000 });
  }
  expect(errors, "no uncaught errors in the user app").toEqual([]);

  // A guest with an old link is asked to sign in first (the sign-in check runs before the
  // services switch), then lands on the dashboard like everyone else.
  const guest = await (await browser.newContext({ baseURL: "http://localhost:5173" })).newPage();
  await guest.goto("/services/book-service");
  await guest.waitForURL(/\/(sign-in|dashboard)/, { timeout: 20_000 });
  // The sign-in pages' slides show what launches, not services (BUG-048): step through every
  // slide, check its image loaded, and that nothing advertises services.
  await guest.goto("/sign-in");
  const dots = guest.getByRole("button", { name: /^Go to slide \d+$/ });
  await expect(dots.first()).toBeVisible({ timeout: 20_000 });
  const titles: string[] = [];
  for (let i = 0; i < (await dots.count()); i++) {
    await dots.nth(i).click();
    await guest.waitForTimeout(1_200);
    const loaded = await guest.locator("img").evaluateAll((imgs) =>
      imgs.filter((img) => (img as HTMLImageElement).src.includes("unsplash")).every((img) => (img as HTMLImageElement).naturalWidth > 0));
    expect(loaded, `slide ${i + 1} image loads`).toBe(true);
    titles.push((await guest.locator("h1, h2, h3").allInnerTexts()).join(" | "));
  }
  const page2 = await guest.locator("body").innerText();
  expect(titles.join(" ") + page2).not.toMatch(/stylists|barbers|catering|plumbing|technicians|on-demand services/i);
  await guest.screenshot({ path: "e2e/test-results/journey-28-sign-in-slides.png" });
  await guest.context().close();

  // Provider app: no Service Catalog in the account menu; its old links go to the dashboard.
  const providerContext = await browser.newContext({ baseURL: "http://localhost:5174" });
  const seller = await providerContext.newPage();
  const sellerErrors = await collectErrors(seller);
  await signIn(seller, "qa-seller", "/");
  await seller.waitForURL(/dashboard/);
  await seller.getByRole("button", { name: "Partner menu" }).click();
  await expect(seller.getByRole("menuitem").first()).toBeVisible();
  await expect(seller.getByText("Service Catalog")).toHaveCount(0);
  await expect(servicesLinks(seller, "/service-provider")).toHaveCount(0);
  for (const path of ["/service-provider", "/service-provider/service-verification/select-services"]) {
    await seller.goto(path);
    await seller.waitForURL(/\/dashboard/, { timeout: 20_000 });
  }
  expect(sellerErrors, "no uncaught errors in the provider app").toEqual([]);
  await providerContext.close();
});
