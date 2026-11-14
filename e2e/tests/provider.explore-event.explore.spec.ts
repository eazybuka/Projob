// Temporary: walk the event wizard and record each step.
import { test } from "@playwright/test";
import { signIn } from "./accounts";
import { writeFileSync } from "fs";

test("explore event wizard", async ({ page }) => {
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  await page.goto("/events/add-event");
  await page.getByPlaceholder("e.g. Lagos Tech Fest 2026").fill("QA Event (test)");
  await page.getByPlaceholder(/Explain the highlights/).fill("QA test event for automated testing. Not a real event, please ignore.");
  await page.getByRole("button", { name: "Proceed to Date, Time & Venue" }).click();
  await page.waitForTimeout(2500);
  writeFileSync("e2e/test-results/explore-event-step2.yml", await page.locator("main").ariaSnapshot());
  await page.screenshot({ path: "e2e/test-results/explore-event-step2.png", fullPage: true });
  const dates = page.locator("main input[type='datetime-local']");
  console.log("datetime inputs:", await dates.count(), "types:", await page.locator("main input").evaluateAll((els) => els.map((e) => (e as HTMLInputElement).type).join(",")));
  await dates.nth(0).fill("2026-12-20T18:00");
  await dates.nth(1).fill("2026-12-20T21:00");
  await page.getByPlaceholder("e.g. Eko Convention Centre").fill("QA Hall");
  await page.getByPlaceholder(/Plot 1415/).fill("1 Test Street, Ikeja");
  await page.getByRole("button", { name: "Proceed to Ticketing" }).click();
  await page.waitForTimeout(2500);
  console.log("URL now:", page.url());
  writeFileSync("e2e/test-results/explore-event-step3.yml", await page.locator("body").ariaSnapshot());
  await page.screenshot({ path: "e2e/test-results/explore-event-step3.png", fullPage: true });
});
