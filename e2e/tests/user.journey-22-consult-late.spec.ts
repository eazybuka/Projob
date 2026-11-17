import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-08 (customer + expert): the expert joins the call more than 15 minutes late for the session
// journey 20 booked with CONSULT_LATE=1. The customer is offered an extension or a 25% refund
// and keeps the scheduled end. The refund itself is paid when the sweep settles the session
// (10 minutes after the booked hour): journey 23. Takes about 17 minutes of real time.
const media = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"];
test.use({ timezoneId: "Africa/Lagos", permissions: ["camera", "microphone"], launchOptions: { args: media } });

const session = async (orderId: string) => (await db().collection("consultationSessions").doc(orderId).get()).data() ?? {};

test("J-08: the expert joins late and the customer keeps the scheduled end", async ({ page, browser }) => {
  const orderId = need("consultLateOrderId");
  const startMs = Number(need("consultLateStartMs"));
  // The wait for the start counts against the limit too: allow it, plus the 17 minutes after.
  test.setTimeout(Math.max(0, startMs - Date.now()) + 25 * 60_000);
  const until = async (ms: number) => { if (ms > Date.now()) await page.waitForTimeout(ms - Date.now()); };

  // The customer is there on time.
  await until(startMs);
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/field-experts/consultation-call?orderId=${orderId}&mode=video`);
  await expect(page.getByText(/Waiting for .+…/).first()).toBeVisible({ timeout: 60_000 });
  await eventually(async () => (await session(orderId)).clientJoinedAt || null, "the customer's join time");

  // The expert arrives 15½ minutes after the start (lateness is rounded to the minute; 15 counts).
  await until(startMs + 15.5 * 60_000);
  const expertContext = await browser.newContext({
    baseURL: "http://localhost:5174", timezoneId: "Africa/Lagos", permissions: ["camera", "microphone"],
  });
  const expert = await expertContext.newPage();
  await signIn(expert, "qa-expert", "/");
  await expert.waitForURL(/dashboard|field-experts/);
  await expert.goto(`/bookings/consultation-call?orderId=${orderId}&mode=video`);
  await expect(page.getByText("Connected", { exact: true }).first()).toBeVisible({ timeout: 90_000 });

  const late = await eventually(async () => {
    const s = await session(orderId);
    return s.providerJoinedLate ? s : null;
  }, "the expert marked late");
  expect(late.providerLateMinutes).toBeGreaterThanOrEqual(15);
  const order = (await db().collection("orders").doc(orderId).get()).data()!;
  expect([order.providerArrivedLate, order.extensionChoicePending]).toEqual([true, true]);

  // The customer is asked, and keeps the booked end time for the 25% refund.
  await expect(page.getByText(/joined .*minutes late/)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "e2e/test-results/journey-22-late-banner.png" });
  const endBefore = order.sessionEndsAt?.toMillis();
  await page.getByRole("button", { name: /Keep Scheduled End/ }).click();
  await expect(page.getByText(/25% refund will be deposited/)).toBeVisible({ timeout: 30_000 });
  const answered = await eventually(async () => {
    const s = await session(orderId);
    return s.extensionAccepted === false ? s : null;
  }, "the customer's answer");
  expect(answered.latePenaltyPercent).toBe(25);
  expect((await db().collection("orders").doc(orderId).get()).data()!.sessionEndsAt?.toMillis()).toBe(endBefore);

  // Both leave; the money waits for the sweep.
  await page.getByTitle("Leave consultation call").click();
  await page.getByRole("button", { name: "Leave Room" }).click();
  await expert.getByTitle("Leave consultation call").click();
  await expert.getByRole("button", { name: "Leave Room" }).click();
  const after = (await db().collection("orders").doc(orderId).get()).data()!;
  expect([after.escrowSettled ?? false, after.escrowRefunded ?? false]).toEqual([false, false]);
  await expertContext.close();
});
