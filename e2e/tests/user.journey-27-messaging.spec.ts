import { test, expect } from "@playwright/test";
import { signIn } from "./accounts";
import { db, eventually } from "./db";

// J-15 (buyer, seller, stranger): a buyer who has never messaged the seller starts a chat from
// the seller's profile, the seller answers from the provider app's inbox, and the buyer sees
// the reply live. A third person who opens the same chat link sees nothing. Runs on the rules
// deployed 2026-11-17: threads are created and joined only by openConversation (BUG-026/027,
// BUG-045/046). The buyer is the QA promoter (a customer account with no prior chat).
const THREAD = "market_qa-promoter_qa-seller";
const messages = async () =>
  (await db().collection("conversations").doc(THREAD).collection("messages").get()).docs.map((d) => d.data());

test("J-15: buyer and seller message each other; a stranger can't read the chat", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const run = `${Date.now()}`.slice(-6);
  const ask = `QA test ${run}: is this still available?`;
  const answer = `QA test ${run}: yes, it is.`;

  // Buyer: first message to the seller, from the seller's public profile.
  await signIn(page, "qa-promoter");
  await page.waitForURL(/dashboard/);
  await page.goto("/providers/qa-seller");
  await page.getByRole("button", { name: "Message", exact: true }).click();
  await page.waitForURL(new RegExp(`message-expert\\?requestId=${THREAD}`), { timeout: 30_000 });
  const thread = await eventually(async () => (await db().collection("conversations").doc(THREAD).get()).data() ?? null, "the thread, opened on the server");
  expect([...thread.participants].sort()).toEqual(["qa-promoter", "qa-seller"]);
  await page.getByPlaceholder(/^Message /).fill(ask);
  await page.getByRole("button", { name: "Send message" }).click();
  await eventually(async () => (await messages()).find((m) => m.text === ask && m.senderId === "qa-promoter") || null, "the buyer's message");

  // Seller: finds it in the inbox and answers.
  const sellerContext = await browser.newContext({ baseURL: "http://localhost:5174" });
  const seller = await sellerContext.newPage();
  await signIn(seller, "qa-seller", "/");
  await seller.waitForURL(/dashboard/);
  await seller.goto("/messages");
  await seller.getByText(ask).first().click();
  await expect(seller.getByText(ask).last()).toBeVisible({ timeout: 30_000 });
  await seller.getByPlaceholder(/^Message /).fill(answer);
  await seller.getByRole("button", { name: "Send message" }).click();
  await eventually(async () => (await messages()).find((m) => m.text === answer && m.senderId === "qa-seller") || null, "the seller's reply");

  // Buyer sees the reply without reloading.
  await expect(page.getByText(answer)).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: "e2e/test-results/journey-27-buyer-chat.png", fullPage: true });

  // A stranger with the link: refused by openConversation and the rules, so no messages show.
  const strangerContext = await browser.newContext({ baseURL: "http://localhost:5173" });
  const stranger = await strangerContext.newPage();
  await signIn(stranger, "qa-customer");
  await stranger.waitForURL(/dashboard/);
  await stranger.goto(`/field-experts/message-expert?requestId=${THREAD}&providerId=qa-seller&storeName=QA+Test+Store`);
  await stranger.waitForTimeout(6_000);
  await expect(stranger.getByText(ask)).toHaveCount(0);
  await expect(stranger.getByText(answer)).toHaveCount(0);
  const after = (await db().collection("conversations").doc(THREAD).get()).data()!;
  expect(after.participants).not.toContain("qa-customer");
  await stranger.screenshot({ path: "e2e/test-results/journey-27-stranger.png", fullPage: true });

  await sellerContext.close();
  await strangerContext.close();
});
