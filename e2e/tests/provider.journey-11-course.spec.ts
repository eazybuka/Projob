import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { saveState } from "./state";

// J-05 (expert): the QA expert builds a ₦1,000 course through the 4-step wizard, with one
// multiple-choice and one written exam question. It goes to admin review, and the exam
// answers are kept out of the public course document.
test("J-05: the expert creates a course and submits it for review", async ({ page }) => {
  test.setTimeout(120_000);
  const title = `QA Course ${`${Date.now()}`.slice(-6)} (test)`;
  await signIn(page, "qa-expert", "/");
  await page.waitForURL(/dashboard|field-experts/);
  await page.goto("/field-experts/upload-course");

  // 1. Course info
  await page.getByPlaceholder("e.g. Masterclass in Advanced Electrical Wiring").fill(title);
  await page.getByRole("combobox").filter({ hasText: "Select Category" }).click();
  await page.getByRole("option").first().click();
  await page.getByPlaceholder("e.g. 25000").fill("1000");
  await page.getByPlaceholder(/Describe what students will learn/).fill("QA test course for automated testing. Not a real course, please ignore.");
  await page.getByRole("button", { name: /Next: Curriculum/ }).click();

  // 2. Curriculum: the default module, lesson and quiz are valid as they are. Add one lesson and
  // one in-video question: each click must add exactly one, with its own id (BUG-051: the dev
  // build added two copies with the same id).
  await expect(page.getByPlaceholder("Module Title").first()).toBeVisible();
  await page.getByRole("button", { name: "Add Lesson" }).first().click();
  await page.getByRole("button", { name: "Add In-Video Question" }).first().click();
  await page.getByRole("button", { name: /Next: Exam & Schedule/ }).click();

  // 3. Exam: any day, so the test doesn't depend on the weekday.
  await page.getByRole("combobox").filter({ hasText: "Specific Days" }).click();
  await page.getByRole("option", { name: /Any Day/ }).click();
  // A second, written question the expert grades by hand (BUG-038).
  await page.getByRole("button", { name: "Add Exam Question" }).click();
  await page.getByRole("combobox", { name: "Question 2 answer type" }).click();
  await page.getByRole("option", { name: /Written answer/ }).click();
  await page.getByPlaceholder("Enter the question prompt...").nth(1).fill("In two sentences, explain why industry standards matter.");
  await page.getByRole("button", { name: /Next: Certificate Settings/ }).click();

  // 4. Certificate defaults, then publish.
  await page.getByRole("button", { name: /Publish Course to Catalog/ }).click();
  await page.waitForURL(/\/field-experts\/?$/, { timeout: 30_000 });

  const course = await eventually(async () => {
    const snap = await db().collection("courses").where("title", "==", title).get();
    return snap.empty ? null : snap.docs[0];
  }, "the course in Firestore");
  const c = course.data();
  expect([c.providerId, c.price, c.status]).toEqual(["qa-expert", 1000, "pendingReview"]);
  const lessons = c.modules[0].lessons;
  expect(lessons).toHaveLength(2);
  expect(lessons[0].inVideoQuestions).toHaveLength(1);
  const ids = c.modules.flatMap((m: { id: string; lessons: { id: string; inVideoQuestions?: { id: string }[] }[]; quizQuestions?: { id: string }[] }) => [
    m.id, ...m.lessons.map((l) => l.id), ...m.lessons.flatMap((l) => (l.inVideoQuestions || []).map((q) => q.id)), ...(m.quizQuestions || []).map((q) => q.id),
  ]);
  expect(new Set(ids).size).toBe(ids.length);
  // The answers live only in courseAnswerKeys.
  expect(c.examConfig.questions.every((q: { correctOptionIndex?: number }) => q.correctOptionIndex === undefined)).toBe(true);
  expect(c.modules[0].quizQuestions.every((q: { correctOptionIndex?: number }) => q.correctOptionIndex === undefined)).toBe(true);
  const [mc, written] = c.examConfig.questions;
  expect([mc.type, written.type, written.options]).toEqual(["multiple_choice", "open_ended", undefined]);
  const key = (await db().collection("courseAnswerKeys").doc(course.id).get()).data();
  expect(key?.questions).toEqual([{ id: mc.id, correctOptionIndex: 0 }]); // nothing to key for the written one
  saveState({ courseId: course.id, courseTitle: title });
});
