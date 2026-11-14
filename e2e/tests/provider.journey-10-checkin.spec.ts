import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-06 (door): the organiser checks the ticket in once; a second check-in is refused.
test("J-06: the organiser checks the ticket in once", async ({ page }) => {
  const eventId = need("eventId");
  const ticketId = need("ticketId");
  const code = need("ticketCode");
  const ticketRef = db().collection("eventTickets").doc(ticketId);
  await signIn(page, "qa-seller", "/");
  await page.waitForURL(/dashboard/);
  await page.goto(`/events/check-in-guest/${eventId}`);
  const box = page.getByPlaceholder(/Enter Ticket Code/);
  await box.fill(code);
  await page.getByRole("button", { name: "Validate & Check In" }).click();
  const status = await eventually(async () => {
    const s = (await ticketRef.get()).data()?.status;
    return s && s !== "valid" ? s : null;
  }, "the ticket checked in");
  expect(["checked_in", "used", "scanned"]).toContain(status);
  const checkedAt = (await ticketRef.get()).data()?.checkedInAt;
  await page.screenshot({ path: "e2e/test-results/journey-10-checked-in.png", fullPage: true });

  // The same ticket again: refused, and nothing changes.
  await box.fill(code);
  await page.getByRole("button", { name: "Validate & Check In" }).click();
  await expect(page.getByText(/already|used|checked in/i).first()).toBeVisible({ timeout: 15_000 });
  const again = (await ticketRef.get()).data();
  expect(again?.status).toBe(status);
  expect(String(again?.checkedInAt?.toMillis?.() ?? again?.checkedInAt)).toBe(String(checkedAt?.toMillis?.() ?? checkedAt));
  await page.screenshot({ path: "e2e/test-results/journey-10-second-scan.png", fullPage: true });
});
