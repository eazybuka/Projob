import { test, expect } from "@playwright/test";
import { account } from "./accounts";
import { db, eventually } from "./db";
import { need, saveState } from "./state";

// J-05 / J-17: an admin overrides the disputed grade to 80%, which passes and issues the certificate.
test("J-05: the admin overrides the grade; the certificate is issued", async ({ page, browser }) => {
  const courseId = need("courseId");
  const enrollmentId = `qa-customer_${courseId}`;
  const a = account("qa-admin");
  await page.goto("/auth/login");
  await page.locator('input[type="email"]').first().fill(a.email);
  await page.locator('input[type="password"]').first().fill(a.password);
  await page.getByRole("button", { name: /sign in|log in|login/i }).first().click();
  await page.waitForURL((u) => !/login/.test(u.toString()));
  await page.goto(`/courses/${courseId}`);
  await page.getByRole("button", { name: "Resolve Dispute" }).first().click();
  await page.locator("input[type='radio'][value='override']").check();
  await page.locator("input[type='number']").last().fill("80");
  await expect(page.getByText(/Meets Passing Threshold/)).toBeVisible();
  await page.getByPlaceholder(/Explain the rationale/).fill("The answer meets the rubric: both reasons are named and explained.");
  await page.locator("button[type='submit']").last().click();

  const e = await eventually(async () => {
    const d = (await db().collection("courseEnrollments").doc(enrollmentId).get()).data();
    return d?.disputeStatus === "resolved" && d?.certificateId ? d : null;
  }, "the dispute resolved with a certificate");
  expect([e.finalGradePercentage, e.passed, e.disputeResolution?.resolution]).toEqual([80, true, "override"]);
  expect(e.disputeResolution?.resolvedBy).not.toBe("admin"); // the server function did it, not the client fallback
  const cert = (await db().collection("certificates").doc(e.certificateId).get()).data();
  expect([cert?.userId, cert?.courseId]).toEqual(["qa-customer", courseId]);
  saveState({ certificateId: e.certificateId });

  // Anyone (signed out) can verify it on the user app.
  const guest = await browser.newPage();
  await guest.goto(`http://localhost:5173/verify-certificate/${e.certificateId}`);
  await expect(guest.getByText(need("courseTitle")).first()).toBeVisible({ timeout: 30_000 });
  await expect(guest.getByText("80%").first()).toBeVisible();
  await guest.screenshot({ path: "e2e/test-results/journey-17-certificate.png", fullPage: true });
  await guest.close();
});
