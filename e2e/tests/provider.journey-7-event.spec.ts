import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { saveState } from "./state";

// J-06 (organiser): the QA seller creates a paid event and submits it for approval.
test("J-06: the organiser creates a paid event and submits it for approval", async ({ page }) => {
  const title = `QA Event ${`${Date.now()}`.slice(-6)} (test)`;
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  await page.goto("/events/add-event");
  await page.getByPlaceholder("e.g. Lagos Tech Fest 2026").fill(title);
  await page.getByPlaceholder(/Explain the highlights/).fill("QA test event for automated testing. Not a real event, please ignore.");
  await page.getByRole("button", { name: "Proceed to Date, Time & Venue" }).click();
  // A date a month ahead, in the evening.
  const day = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const dates = page.locator("main input[type='datetime-local']");
  await dates.nth(0).fill(`${day}T18:00`);
  await dates.nth(1).fill(`${day}T21:00`);
  await page.getByPlaceholder("e.g. Eko Convention Centre").fill("QA Hall");
  await page.getByPlaceholder(/Plot 1415/).fill("1 Test Street, Ikeja");
  await page.getByRole("button", { name: "Proceed to Ticketing" }).click();
  await expect(page.getByText("General Admission").first()).toBeVisible();
  await page.getByRole("button", { name: "Submit for Admin Approval" }).click();

  const event = await eventually(async () => {
    const snap = await db().collection("events").where("title", "==", title).get();
    return snap.empty ? null : snap.docs[0];
  }, "the event in Firestore");
  const e = event.data();
  expect(e.status).not.toBe("published"); // waits for an admin
  expect([e.providerId ?? e.userId, e.ticketTiers?.[0]?.price, e.ticketTiers?.[0]?.remainingStock]).toEqual(["qa-seller", 5000, 100]);
  saveState({ eventId: event.id, eventTitle: title });
});
