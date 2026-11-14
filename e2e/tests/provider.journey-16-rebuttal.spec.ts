import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-05 (expert): answer the customer's dispute.
test("J-05: the expert replies to the dispute", async ({ page }) => {
  const enrollmentId = `qa-customer_${need("courseId")}`;
  await signIn(page, "qa-expert", "/");
  await page.waitForURL(/dashboard|field-experts/);
  await page.goto("/bookings/grade-candidate");
  await page.getByRole("button", { name: /Disputed \(/ }).click();
  const row = page.getByText(need("courseTitle")).locator("xpath=ancestor::*[.//button[contains(., 'View Dispute')]][1]");
  await row.getByRole("button", { name: /View Dispute/ }).click();
  await page.getByRole("button", { name: /Submit Rebuttal/ }).click();
  await page.getByRole("dialog").locator("textarea").fill("The answer named the reasons but didn't explain how standards are checked, which the rubric asks for.");
  await page.getByRole("button", { name: "Submit to Review Dossier" }).click();
  const e = await eventually(async () => {
    const d = (await db().collection("courseEnrollments").doc(enrollmentId).get()).data();
    return d?.providerRebuttal ? d : null;
  }, "the rebuttal saved");
  expect(e.disputeStatus).toBe("open");
});
