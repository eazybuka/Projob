import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need, saveState } from "./state";

// J-05 (customer): buy the QA course by card, finish the lesson and module quiz, and sit the
// exam. It has a written question, so it waits for the expert to grade it (journey 14).
test.describe.serial("course", () => {
  const enrollmentRef = () => db().collection("courseEnrollments").doc(`qa-customer_${need("courseId")}`);

  test("J-05: buy the course by card; the expert's 85% is held", async ({ page }) => {
    test.setTimeout(180_000);
    test.skip((await enrollmentRef().get()).data()?.paymentStatus === "paid", "already bought on an earlier run");
    const courseId = need("courseId");
    await signIn(page, "qa-customer");
    await page.waitForURL(/dashboard/);
    await page.goto(`/courses/${courseId}`);
    await page.getByRole("button", { name: /Enroll Now • ₦1,000/ }).click();
    await page.waitForURL(/paystack/, { timeout: 60_000 });
    await expect(page.getByText("NGN 1,000").first()).toBeVisible();
    await page.getByText("Success", { exact: true }).click();
    await page.getByRole("button", { name: "Pay NGN 1,000" }).click();
    await page.waitForURL(/localhost:5173/, { timeout: 90_000 });

    const enrollment = await eventually(async () => {
      const e = (await enrollmentRef().get()).data();
      return e?.paymentStatus === "paid" ? e : null;
    }, "the paid enrollment", 90_000);
    expect(enrollment.userId).toBe("qa-customer");
    // ₦1,000 course: the expert's ₦850 is held for 48 hours, EazyBuka keeps ₦150.
    const hold = await eventually(async () =>
      (await db().collection("earning_holds").doc(`paystack:charge:${enrollment.paymentReference}`).get()).data() ?? null,
    "the expert's held earnings");
    expect([hold.providerId, hold.amount, hold.status]).toEqual(["qa-expert", 850, "held"]);
  });

  test("J-05: finish the lesson and the module quiz", async ({ page }) => {
    const courseId = need("courseId");
    test.skip(!!(await enrollmentRef().get()).data()?.progress?.completedLessonIds?.length, "already done on an earlier run");
    await signIn(page, "qa-customer");
    await page.waitForURL(/dashboard/);
    await page.goto(`/courses/${courseId}/learn`);
    await page.getByRole("button", { name: "Mark as Completed" }).click();
    await expect(page.getByText("Completed").first()).toBeVisible();

    await page.getByRole("button", { name: /Module Assessment \(1\)/ }).click();
    await page.getByRole("button", { name: "Start Module Assessment" }).click();
    await page.getByRole("button", { name: /Understanding the baseline methodology/ }).click();
    await page.getByRole("button", { name: "Submit Answers & Review" }).click();
    await expect(page.getByText(/Correct ✓/).first()).toBeVisible({ timeout: 30_000 });

    const progress = await eventually(async () => {
      const p = (await enrollmentRef().get()).data()?.progress;
      return p?.completedLessonIds?.length && p?.moduleQuizAnswers ? p : null;
    }, "progress saved");
    expect(progress.completedLessonIds.length).toBe(1);
    await page.screenshot({ path: "e2e/test-results/journey-13-quiz.png", fullPage: true });
  });

  test("J-05: sit the exam; the written answer waits for the expert", async ({ page }) => {
    const courseId = need("courseId");
    test.skip(!!(await enrollmentRef().get()).data()?.examAttempts?.length, "already sat on an earlier run");
    await signIn(page, "qa-customer");
    await page.waitForURL(/dashboard/);
    await page.goto(`/courses/${courseId}/learn`);
    await page.getByRole("button", { name: "Certification Exam" }).click();
    await page.getByRole("button", { name: /Take Exam Immediately/ }).click();
    await page.waitForURL(/\/exam$/);
    await page.getByRole("button", { name: /Strict adherence to industry standards/ }).click();
    await page.getByRole("button", { name: "Next" }).click();
    await page.getByPlaceholder("Type your response here...").fill("Standards keep people safe. They also make the work repeatable and checkable.");
    await page.getByRole("button", { name: /Finish & Submit Exam|Review & Submit/ }).first().click();
    await page.getByRole("button", { name: "Confirm & Submit" }).click();
    await page.waitForURL(/exam\/result/, { timeout: 60_000 });

    const e = await eventually(async () => {
      const d = (await enrollmentRef().get()).data();
      return d?.examSchedule?.status === "submitted" ? d : null;
    }, "the exam waiting for grading");
    expect([e.passed, e.certificateId ?? null]).toEqual([false, null]);
    expect(e.examAttempts.at(-1)).toMatchObject({ status: "needs_review", gradedBy: "pending_instructor" });
    await page.screenshot({ path: "e2e/test-results/journey-13-awaiting-grade.png", fullPage: true });
  });
});
