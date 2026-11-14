// Temporary: records what a page contains (accessibility outline) to write real tests from.
import { test } from "@playwright/test";
import { signIn } from "./accounts";
import { writeFileSync } from "fs";

test("explore", async ({ page }) => {
  await signIn(page, process.env.AS || "qa-customer");
  await page.waitForURL(/dashboard/);
  for (const path of (process.env.EXPLORE || "/promote").split(",")) {
    await page.goto(path);
    await page.waitForTimeout(4000);
    if (process.env.CLICK) {
      await page.getByRole(process.env.CLICK_ROLE === "tab" ? "tab" : "button", { name: process.env.CLICK }).first().click();
      await page.waitForTimeout(3000); // after click
      console.log('URL after click:', page.url());
    }
    const name = `explore-user${path.replace(/\W+/g, "_")}`;
    writeFileSync(`e2e/test-results/${name}.yml`, await page.locator("main").ariaSnapshot().catch(() => page.locator("body").ariaSnapshot()));
    await page.screenshot({ path: `e2e/test-results/${name}.png`, fullPage: true });
  }
});
