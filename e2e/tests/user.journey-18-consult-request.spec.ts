import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { saveState } from "./state";

// J-08 (customer): ask for an online consultation in the QA expert's field. Matching offers it
// to every verified expert in the field (on production that's the QA expert and two of the
// owner's own accounts).
const FIELD_ID = "7inDo5RbNFjQoDtgDqiy"; // hairstyle

test("J-08: the customer requests an online consultation", async ({ page }) => {
  test.setTimeout(120_000);
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/field-experts/${FIELD_ID}`);
  await page.getByRole("button", { name: /Match Me Now/ }).click();
  await page.getByPlaceholder(/Need architectural review/).fill("QA test consultation. Not a real request, please ignore.");
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByRole("button", { name: "Beginner", exact: true }).click();
  await expect(page.getByText("Estimated Total")).toBeVisible();
  await page.screenshot({ path: "e2e/test-results/journey-18-quote.png" });
  await page.getByRole("button", { name: /Continue/ }).click();
  await page.getByRole("button", { name: /Stream video/ }).click();
  await page.getByRole("button", { name: /Find Verified Expert/ }).click();
  await page.waitForURL(/match-result\//, { timeout: 60_000 });
  const requestId = page.url().split("/match-result/")[1].split(/[?#]/)[0];
  const r = await eventually(async () => (await db().collection("consultationRequests").doc(requestId).get()).data() ?? null, "the request");
  expect([r.userId, r.preferences?.sessionType]).toEqual(["qa-customer", "online"]);
  // The QA expert is offered it.
  await eventually(async () => (await db().doc(`users/qa-expert/incomingConsultations/${requestId}`).get()).exists || null, "the offer to the QA expert");
  saveState({ consultRequestId: requestId });
  await page.screenshot({ path: "e2e/test-results/journey-18-waiting.png", fullPage: true });
});
