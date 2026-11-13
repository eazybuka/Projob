// Chat threads are created and joined only by openConversation (BUG-026/027).
// Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";
import {marketThreadId} from "../src/conversations.js";

const fft = functionsTest();
let db: Firestore;

/**
 * @param {string} uid The caller.
 * @param {object} data The request.
 * @return {Promise<{conversationId: string, created: boolean}>} The result.
 */
function open(uid: string, data: object) {
  return fft.wrap(fns.openConversation as never)({data, auth: {uid, token: {}}} as never) as Promise<{conversationId: string; created: boolean}>;
}
const thread = async (id: string) => (await db.collection("conversations").doc(id).get()).data();

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST) throw new Error("FIRESTORE_EMULATOR_HOST is not set — refusing to run against a real project");
  db = getFirestore();
  await db.collection("users").doc("chat_buyer").set({firstName: "Bisi", lastName: "Buyer", role: "client"});
  await db.collection("users").doc("chat_customer").set({firstName: "Kemi", role: "client"});
  await db.collection("users").doc("chat_seller").set({businessName: "Seyi Stores", role: "provider", email: "private@example.com"});
  await db.collection("publicProfiles").doc("chat_seller").set({displayName: "Seyi Stores", photoURL: "https://example.com/seyi.jpg"});
  await db.collection("product_orders").doc("chat_po").set({buyerId: "chat_repeat", providerId: "chat_seller"});
  await db.collection("users").doc("chat_repeat").set({firstName: "Ade", role: "client"});
  await db.collection("consultationRequests").doc("chat_req").set({
    userId: "chat_client", acceptedBy: "chat_expert", acceptedByName: "Dr Eze", expertiseType: "Law", status: "accepted",
  });
});
after(async () => {
  fft.cleanup();
  await db?.terminate();
});

describe("marketplace threads", () => {
  it("a buyer opens a thread with a seller; names and photo come from the server", async () => {
    const id = marketThreadId("chat_buyer", "chat_seller");
    const res = await open("chat_buyer", {conversationId: id, recipientId: "chat_seller", title: "Inquiry: Bag"});
    assert.deepEqual(res, {conversationId: id, created: true});
    const t = await thread(id);
    assert.deepEqual(t?.participants, ["chat_buyer", "chat_seller"]);
    assert.deepEqual([t?.userId, t?.expertId, t?.userName, t?.expertName, t?.title],
      ["chat_buyer", "chat_seller", "Bisi Buyer", "Seyi Stores", "Inquiry: Bag"]);
    assert.equal(JSON.stringify(t).includes("private@example.com"), false);
    // Opening it again (either side) just returns it.
    assert.equal((await open("chat_seller", {conversationId: id, recipientId: "chat_buyer"})).created, false);
  });

  it("won't start a thread with someone who isn't a seller", async () => {
    const id = marketThreadId("chat_buyer", "chat_customer");
    await assert.rejects(open("chat_buyer", {conversationId: id, recipientId: "chat_customer"}), /only message sellers/);
    assert.equal(await thread(id), undefined);
  });

  it("lets a seller write to someone who ordered from them, and no one else", async () => {
    await open("chat_seller", {conversationId: marketThreadId("chat_seller", "chat_repeat"), recipientId: "chat_repeat"});
    await assert.rejects(
      open("chat_seller", {conversationId: marketThreadId("chat_seller", "chat_customer"), recipientId: "chat_customer"}),
      /once they've ordered from you/
    );
  });

  it("refuses a thread id that isn't the caller's pair", async () => {
    // Opening the buyer and seller's thread while claiming to be someone else.
    await assert.rejects(open("chat_customer", {conversationId: marketThreadId("chat_buyer", "chat_seller"), recipientId: "chat_seller"}),
      /not part of this conversation/);
    await assert.rejects(open("chat_customer", {conversationId: "market_chat_customer_zzz", recipientId: "chat_seller"}), /isn't valid/);
    await assert.rejects(open("chat_customer", {conversationId: "../users/x", recipientId: "chat_seller"}), /isn't valid/);
  });
});

describe("booking threads", () => {
  it("the client and the expert on a request can open its thread; a stranger can't", async () => {
    await assert.rejects(open("chat_stranger", {conversationId: "chat_req"}), /not part of this booking/);
    const res = await open("chat_client", {conversationId: "chat_req"});
    assert.equal(res.created, true);
    const t = await thread("chat_req");
    assert.deepEqual([t?.userId, t?.expertId, t?.expertName, t?.title], ["chat_client", "chat_expert", "Dr Eze", "Law"]);
    assert.equal((await open("chat_expert", {conversationId: "chat_req"})).created, false);
  });

  it("nobody joins an existing thread they aren't a party to", async () => {
    await assert.rejects(open("chat_stranger", {conversationId: "chat_req"}), /not part of this conversation/);
    assert.deepEqual((await thread("chat_req"))?.participants, ["chat_client", "chat_expert"]);
  });

  it("a party missing from an older thread's list is added, and only them", async () => {
    await db.collection("conversations").doc("chat_old").set({userId: "chat_client", expertId: "chat_expert", participants: ["chat_client"]});
    await open("chat_expert", {conversationId: "chat_old"});
    assert.deepEqual((await thread("chat_old"))?.participants, ["chat_client", "chat_expert"]);
  });

  it("refuses a thread for a booking that doesn't exist", async () => {
    await assert.rejects(open("chat_client", {conversationId: "no_such_booking"}), /couldn't find the booking/);
  });
});
