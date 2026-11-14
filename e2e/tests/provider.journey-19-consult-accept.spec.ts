import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";

// J-08 (expert): the QA expert accepts the customer's consultation request. Experts have
// 1 minute to accept, so this runs alongside journey 18 (see the J-08 note in the plan):
// it waits for the offer to arrive, then accepts it.
test("J-08: the expert accepts the request", async ({ page }) => {
  test.setTimeout(180_000);
  await signIn(page, "qa-expert", "/");
  await page.waitForURL(/dashboard|field-experts/);
  const startedAt = Date.now() - 60_000;
  const offer = await eventually(async () => {
    const s = await db().collection("users").doc("qa-expert").collection("incomingConsultations").where("userId", "==", "qa-customer").get();
    return s.docs.find((d) => d.data().status === "pending" && (d.data().createdAt?.toMillis?.() ?? 0) > startedAt) ?? null;
  }, "an offer from the QA customer", 120_000);
  await page.goto("/field-experts");
  const card = page.getByText("QA Customer").first().locator("xpath=ancestor::*[.//button[normalize-space()='Accept Request']][1]");
  await card.getByRole("button", { name: "Accept Request" }).click();
  await expect(page.getByText(/Request accepted!/)).toBeVisible({ timeout: 30_000 });
  const r = await eventually(async () => {
    const d = (await db().collection("consultationRequests").doc(offer.id).get()).data();
    return d?.acceptedBy ? d : null;
  }, "the request matched");
  expect([r.acceptedBy, r.status]).toEqual(["qa-expert", "accepted"]);
});
