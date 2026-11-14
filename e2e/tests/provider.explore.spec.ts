// Temporary: records what a page contains (accessibility outline) to write real tests from.
import { test } from "@playwright/test";
import { signIn } from "./accounts";
import { writeFileSync } from "fs";

test("explore", async ({ page }) => {
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  for (const path of (process.env.EXPLORE || "/marketplace/products/new").split(",")) {
    await page.goto(path);
    await page.waitForTimeout(4000);
    if (process.env.CLICK) {
      await page.getByRole("button", { name: process.env.CLICK }).first().click();
      await page.waitForTimeout(1500);
    }
    writeFileSync(`e2e/test-results/explore${path.replace(/\W+/g, "_")}.yml`, await page.locator("body").ariaSnapshot());
    await page.screenshot({ path: `e2e/test-results/explore${path.replace(/\W+/g, "_")}.png`, fullPage: true });
  }
});
