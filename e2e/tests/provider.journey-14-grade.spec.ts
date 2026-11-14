import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-05 (expert): grade the customer's exam below the pass mark (BUG-038).
test("J-05: the expert grades the exam 60% (below the 70% pass mark)", async ({ page }) => {
  const enrollmentId = `qa-customer_${need("courseId")}`;
  await signIn(page, "qa-expert", "/");
  await page.waitForURL(/dashboard|field-experts/);
  await page.goto("/bookings/grade-candidate");
  const row = page.getByText(need("courseTitle")).locator("xpath=ancestor::*[.//button[contains(., 'Grade Exam')]][1]");
  await row.getByRole("button", { name: /Grade Exam/ }).click();
  await expect(page.getByText("Standards keep people safe").first()).toBeVisible({ timeout: 30_000 });
  await page.getByLabel(/Final Score Percentage/).or(page.locator("input[type='number']")).first().fill("60");
  await expect(page.getByText(/Below Threshold/)).toBeVisible();
  await page.getByPlaceholder(/Well done!/).fill("The written answer is too short: say how standards are checked on site.");
  await page.getByRole("button", { name: /Approve Grade/ }).click();

  const e = await eventually(async () => {
    const d = (await db().collection("courseEnrollments").doc(enrollmentId).get()).data();
    return d?.examSchedule?.status === "graded" ? d : null;
  }, "the graded exam");
  expect([e.finalGradePercentage, e.passed, e.certificateId ?? null]).toEqual([60, false, null]);
});
