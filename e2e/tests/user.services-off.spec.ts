import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db } from "./db";

// Phase 7, your decision: while services are paused, a customer who booked one before sees
// nothing of it: no Services tab or count on My Orders, and an old link to the booking says
// services are paused instead of showing it. Uses a sample booking, deleted afterwards.

test("a past service booking is hidden on My Orders, and its link says services are paused", async ({ page }) => {
  const ref = db().collection("orders").doc(`qa-service-${Date.now().toString(36)}`);
  await ref.set({
    userId: "qa-customer-2", providerId: "qa-seller", orderType: "service", orderStatus: "completed",
    paymentStatus: "paid", totalAmount: 5000, service: { serviceName: "QA sample service" }, createdAt: new Date(),
  });
  try {
    await signIn(page, "qa-customer-2");
    await page.waitForURL(/dashboard/);
    await page.goto("/order");
    await expect(page.getByRole("tab", { name: /Marketplace Goods/ })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("tab", { name: /^Services/ })).toHaveCount(0);
    await expect(page.getByRole("tab", { name: /Pending Payments/ })).toHaveCount(0);
    await page.goto(`/order/${ref.id}`);
    await expect(page.getByText("Service bookings are paused")).toBeVisible({ timeout: 20_000 });
    await expect(page.getByText("QA sample service")).toHaveCount(0);
  } finally {
    await ref.delete();
  }
});
