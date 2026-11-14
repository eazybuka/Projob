// Temporary: records admin pages while writing tests.
import { test } from "@playwright/test";
import { account } from "./accounts";
import { writeFileSync } from "fs";

test("explore admin", async ({ page }) => {
  const a = account("qa-admin");
  await page.goto("/auth/login");
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
  await page.waitForURL((u) => !/login/.test(u.toString()));
  for (const path of (process.env.EXPLORE || "/events").split(",")) {
    await page.goto(path);
    await page.waitForTimeout(5000);
    if (process.env.CLICK) {
      await page.getByRole("button", { name: process.env.CLICK }).first().click();
      await page.waitForTimeout(2500);
      console.log("URL after click:", page.url());
    }
    writeFileSync(`e2e/test-results/explore-admin${path.replace(/\W+/g, "_")}.yml`, await page.locator("body").ariaSnapshot());
  }
});
