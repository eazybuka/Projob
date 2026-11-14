import { test, expect } from "@playwright/test";
import { account } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-06 / J-17: an admin approves the organiser's event, which publishes it.
test("J-06: the admin approves the QA event", async ({ page }) => {
  const eventId = need("eventId");
  const title = need("eventTitle");
  const a = account("qa-admin");
  await page.goto("/auth/login");
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
  await page.waitForURL((u) => !/login/.test(u.toString()));
  await page.goto("/events");
  page.on("dialog", (d) => d.accept());
  const card = page.getByText(title, { exact: true }).locator("xpath=ancestor::*[.//button[normalize-space()='Approve']][1]");
  await card.getByRole("button", { name: "Approve" }).click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: /approve|confirm|yes/i });
  if (await confirm.count()) await confirm.first().click();
  const status = await eventually(async () => {
    const s = (await db().collection("events").doc(eventId).get()).data()?.status;
    return s === "published" || s === "Active" ? s : null;
  }, "the event published");
  expect(["published", "Active"]).toContain(status);
});
