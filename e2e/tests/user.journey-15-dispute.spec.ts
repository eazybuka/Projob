import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db } from "./db";
import { need } from "./state";

// J-05 (customer): dispute the expert's grade.
test("J-05: the customer disputes the 60% grade", async ({ page }) => {
  const courseId = need("courseId");
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/courses/${courseId}/learn`);
  await page.getByRole("button", { name: "Certification Exam" }).click();
  await expect(page.getByText("Instructor-Graded Result: 60%")).toBeVisible({ timeout: 30_000 });
  await page.getByRole("button", { name: "Dispute This Grade" }).click();
  await page.getByPlaceholder(/Explain why your answer is correct/).fill("My answer covered safety and repeatability, which the lessons list as the two reasons.");
  await page.getByRole("button", { name: "Submit Dispute" }).click();
  await expect(page.getByText("Dispute Under Review")).toBeVisible({ timeout: 30_000 });
  const e = (await db().collection("courseEnrollments").doc(`qa-customer_${courseId}`).get()).data();
  expect(e?.disputeStatus).toBe("open");
});
