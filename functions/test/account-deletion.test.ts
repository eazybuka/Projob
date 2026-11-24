// BUG-069 (NDPA): account deletion on request. Runs in `test:ledger` (Firestore + Auth emulators).
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import {getAuth} from "firebase-admin/auth";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";

const fft = functionsTest();
let db: Firestore;
const ADMIN = "del_admin";
const call = (fn: unknown, uid: string | null, data: object, admin = false) =>
  fft.wrap(fn as never)({data, auth: uid ? {uid, token: admin ? {admin: true} : {}} : undefined} as never) as Promise<Record<string, unknown>>;

before(async () => {
  if (!process.env.FIRESTORE_EMULATOR_HOST || !process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("needs the Firestore and Auth emulators");
  db = getFirestore();
});
after(() => fft.cleanup());

async function person(uid: string) {
  await getAuth().createUser({uid, email: `${uid}@example.com`}).catch(() => undefined);
  await db.collection("users").doc(uid).set({firstName: "Kemi", lastName: "Ade", email: `${uid}@example.com`, phoneNumber: "+2348000000000", address: "1 Allen Ave", role: "provider", photoURL: "https://x/p.png"});
  await db.collection("publicProfiles").doc(uid).set({displayName: "Kemi's Store"});
  await db.collection("wallets").doc(uid).collection("bankAccounts").doc("b1").set({accountName: "KEMI ADE", accountNumber: "0123456789"});
  await db.collection("verification").doc(`${uid}_kyc`).set({userId: uid, type: "identity_kyc", idNumber: "123"});
  await db.collection("products").doc(`${uid}_p`).set({providerId: uid, title: "Spanner", status: "active"});
  await db.collection("orders").doc(`${uid}_o`).set({userId: "someone", expertId: uid, expertName: "Kemi Ade", expertPhone: "+234800", orderStatus: "approved", paymentStatus: "paid"});
  await db.collection("product_orders").doc(`${uid}_po`).set({buyerId: uid, providerId: "seller", paymentStatus: "released", shippingAddress: {fullName: "Kemi Ade", phone: "0800", street: "1 Allen Ave", city: "Ikeja", state: "Lagos"}});
}

describe("account deletion (NDPA, BUG-069)", () => {
  it("records a request with a 30-day deadline, once", async () => {
    await person("del_a");
    await assert.rejects(call(fns.requestAccountDeletion, null, {}), /sign in/);
    const res = await call(fns.requestAccountDeletion, "del_a", {reason: "privacy"});
    assert.equal(res.status, "pending");
    const days = (Number(res.respondBy) - Date.now()) / 86_400_000;
    assert.ok(days > 29.9 && days <= 30, `due in ${days} days`);
    const req = (await db.collection("account_deletion_requests").doc("del_a").get()).data();
    assert.equal(req?.reason, "privacy");
    const again = await call(fns.requestAccountDeletion, "del_a", {});
    assert.equal(again.respondBy, res.respondBy); // the same request, not a new one
    assert.equal((await db.collection("users").doc("del_a").get()).data()?.deletionRequested, true);
  });

  it("only an admin decides, and a rejection needs a reason", async () => {
    await assert.rejects(call(fns.processAccountDeletion, "del_a", {uid: "del_a", action: "complete"}), /Admins only/);
    await assert.rejects(call(fns.processAccountDeletion, ADMIN, {uid: "del_a", action: "reject"}, true), /Say why/);
  });

  it("won't delete while money or an order is outstanding", async () => {
    await person("del_b");
    await call(fns.requestAccountDeletion, "del_b", {});
    await db.collection("withdrawals").doc("del_b_w").set({userId: "del_b", status: "pending", amount: 1000});
    await assert.rejects(call(fns.processAccountDeletion, ADMIN, {uid: "del_b", action: "complete"}, true), /withdrawal\(s\) still in progress/);
    assert.equal((await db.collection("users").doc("del_b").get()).data()?.email, "del_b@example.com");
    await call(fns.processAccountDeletion, ADMIN, {uid: "del_b", action: "reject", note: "A withdrawal is still being paid out."}, true);
    assert.equal((await db.collection("account_deletion_requests").doc("del_b").get()).data()?.status, "rejected");
  });

  it("completing erases the personal data and keeps the records without it", async () => {
    const res = await call(fns.processAccountDeletion, ADMIN, {uid: "del_a", action: "complete"}, true);
    assert.equal(res.status, "completed");
    await assert.rejects(getAuth().getUser("del_a"), /no user record|user-not-found/i);
    const user = (await db.collection("users").doc("del_a").get()).data() || {};
    assert.equal(user.deleted, true);
    for (const f of ["email", "phoneNumber", "address", "photoURL"]) assert.equal(user[f], undefined, f);
    assert.equal(user.firstName, "Deleted");
    assert.equal((await db.collection("publicProfiles").doc("del_a").get()).exists, false);
    assert.equal((await db.collection("wallets").doc("del_a").collection("bankAccounts").get()).size, 0);
    assert.equal((await db.collection("verification").doc("del_a_kyc").get()).exists, false);
    assert.equal((await db.collection("products").doc("del_a_p").get()).data()?.status, "archived");
    const order = (await db.collection("orders").doc("del_a_o").get()).data() || {};
    assert.equal(order.expertName, "Deleted user");
    assert.equal(order.expertPhone, undefined);
    assert.equal(order.paymentStatus, "paid"); // the record stays
    assert.deepEqual((await db.collection("product_orders").doc("del_a_po").get()).data()?.shippingAddress, {city: "Ikeja", state: "Lagos"});
    const req = (await db.collection("account_deletion_requests").doc("del_a").get()).data();
    assert.equal(req?.status, "completed");
    assert.equal(req?.email, null);
  });

  it("a session still open after deletion can't pay", async () => {
    // The login token outlives the deleted sign-in account by up to an hour.
    await assert.rejects(call(fns.initializeWalletTopUp, "del_a", {amount: 5000}), /account has been deleted/);
    await assert.rejects(call(fns.payWithWallet, "del_a", {}), /account has been deleted/);
  });
});
