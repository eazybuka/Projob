import { test, expect, type Page } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";
import { need } from "./state";

// J-08 (customer + expert): both join the video call for the session journey 20 booked, on
// time. Two browser windows (the user app and the provider app) with Chrome's fake camera and
// microphone, through Stream on production. Checks the join times, "connected", the overlap
// heartbeat and leaving. The session itself completes later, through the settlement sweep
// (10 minutes after the booked hour): journey 23.
const media = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"];
test.use({ timezoneId: "Africa/Lagos", permissions: ["camera", "microphone"], launchOptions: { args: media } });

const session = async (orderId: string) => (await db().collection("consultationSessions").doc(orderId).get()).data() ?? {};

async function leave(page: Page) {
  await page.getByTitle("Leave consultation call").click();
  await page.getByRole("button", { name: "Leave Room" }).click();
}

test("J-08: customer and expert join the call on time", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const orderId = need("consultOrderId");
  const startMs = Number(need("consultStartMs"));
  // The call opens 10 minutes before the booked start.
  const opensIn = startMs - 10 * 60_000 - Date.now();
  if (opensIn > 0) await page.waitForTimeout(opensIn + 5_000);

  // The customer joins first and waits for the expert.
  await signIn(page, "qa-customer");
  await page.waitForURL(/dashboard/);
  await page.goto(`/field-experts/consultation-call?orderId=${orderId}&mode=video`);
  await expect(page.getByText(/Waiting for .+…/).first()).toBeVisible({ timeout: 60_000 });
  await eventually(async () => (await session(orderId)).clientJoinedAt || null, "the customer's join time");

  // The expert joins from the provider app.
  const expertContext = await browser.newContext({
    baseURL: "http://localhost:5174", timezoneId: "Africa/Lagos", permissions: ["camera", "microphone"],
  });
  const expert = await expertContext.newPage();
  await signIn(expert, "qa-expert", "/");
  await expert.waitForURL(/dashboard|field-experts/);
  await expert.goto(`/bookings/consultation-call?orderId=${orderId}&mode=video`);

  await expect(page.getByText("Connected", { exact: true }).first()).toBeVisible({ timeout: 90_000 });
  await expect(expert.getByText("Connected", { exact: true }).first()).toBeVisible({ timeout: 30_000 });
  // Each side plays two videos, its own and the other's (the remote one arrives a few seconds
  // after "Connected"; until then its tile says "Camera off").
  for (const p of [page, expert]) {
    await expect.poll(() => p.evaluate(() => [...document.querySelectorAll("video")].filter((v) => v.videoWidth > 0 && !v.paused).length), { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
  }
  await page.screenshot({ path: "e2e/test-results/journey-21-customer-call.png" });
  await expert.screenshot({ path: "e2e/test-results/journey-21-expert-call.png" });

  const joined = await eventually(async () => {
    const s = await session(orderId);
    return s.providerJoinedAt && s.bothConnectedAt ? s : null;
  }, "both joined and connected");
  expect(joined.providerJoinedLate).not.toBe(true); // joined within 15 minutes of the start
  const order = (await db().collection("orders").doc(orderId).get()).data()!;
  expect(order.orderStatus).toBe("service_started");
  expect(order.callStartedAt).toBeTruthy();

  // Every 30 seconds while connected, each side adds the time they overlapped.
  await eventually(async () => ((await session(orderId)).totalOverlapSeconds ?? 0) >= 30 || null, "an overlap heartbeat", 90_000);

  // The customer leaves (back to the order page), then the expert.
  await leave(page);
  await page.waitForURL(new RegExp(`/order/consultation/${orderId}`), { timeout: 30_000 });
  await leave(expert);
  const left = await eventually(async () => {
    const s = await session(orderId);
    return s.clientLeftAt && s.providerLeftAt ? s : null;
  }, "both left");
  expect(left.clientJoinedAt.toMillis()).toBeLessThan(left.providerJoinedAt.toMillis());
  // Still in escrow: the money moves only when the sweep completes the session.
  const after = (await db().collection("orders").doc(orderId).get()).data()!;
  expect([after.escrowSettled ?? false, after.escrowRefunded ?? false]).toEqual([false, false]);
  await expertContext.close();
});
