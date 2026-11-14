import { test, expect } from "@playwright/test";
import { account } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-05 / J-17: an admin approves the expert's course, which publishes it.
test("J-05: the admin approves the QA course", async ({ page }) => {
  const courseId = need("courseId");
  const title = need("courseTitle");
  const a = account("qa-admin");
  await page.goto("/auth/login");
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
  await page.waitForURL((u) => !/login/.test(u.toString()));
  await page.goto("/courses");
  page.on("dialog", (d) => d.accept());
  const card = page.getByText(title, { exact: true }).locator("xpath=ancestor::*[.//button[normalize-space()='Approve']][1]");
  await card.getByRole("button", { name: "Approve" }).click();
  const confirm = page.getByRole("dialog").getByRole("button", { name: /approve|confirm|yes/i });
  if (await confirm.count()) await confirm.first().click();
  const status = await eventually(async () => {
    const s = (await db().collection("courses").doc(courseId).get()).data()?.status;
    return s === "published" ? s : null;
  }, "the course published");
  expect(status).toBe("published");
});
