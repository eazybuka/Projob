// Which field experts are offered a consultation request (BUG-039). Online sessions go to
// every expert in the field, wherever they are; in-person ones only within 15 km.
// Runs on the Firestore emulator with `npm run test:ledger`.
import {after, before, describe, it} from "node:test";
import assert from "node:assert/strict";
import {getFirestore, Firestore} from "firebase-admin/firestore";
import functionsTest from "firebase-functions-test";
import * as fns from "../src/index.js";

const fft = functionsTest();
let db: Firestore;
const ABUJA = {latitude: 9.0765, longitude: 7.3986, address: "Abuja"};
const FIELD = {id: "field_match_qa", name: "Matching QA"};

/**
 * A verified expert in FIELD who offers consultations.
 * @param {string} id The expert's uid.
 * @param {object | null} location Where they are, or null when they never set it.
 */
async function expert(id: string, location: object | null) {
  await db.collection("users").doc(id).set({firstName: id, role: "provider", location});
  await db.collection("field-experts").doc(id).set({
    verified: true, offersConsultation: true, isAvailableForConsultations: true,
    expertise: [FIELD], expertiseKeys: [FIELD.id, "matching qa"],
  });
}

/**
 * Create a request and run the matching trigger on it.
 * @param {string} id The request id.
 * @param {"online" | "physical"} sessionType The session type.
 * @return {Promise<string[]>} The experts it was offered to.
 */
async function offeredTo(id: string, sessionType: "online" | "physical"): Promise<string[]> {
  const data = {
    userId: "match_client", userName: "Client", expertiseType: FIELD.name, fieldId: FIELD.id,
    userLocation: ABUJA, preferences: {hours: 1, sessionType}, status: "pending",
  };
  const ref = db.collection("consultationRequests").doc(id);
  await ref.set(data);
  const snap = fft.firestore.makeDocumentSnapshot(data, `consultationRequests/${id}`);
  await fft.wrap(fns.notifyNearbyFieldExperts as never)({data: snap, params: {requestId: id}} as never);
  const offered: string[] = [];
  for (const e of ["exp_near", "exp_lagos", "exp_nowhere"]) {
    if ((await db.doc(`users/${e}/incomingConsultations/${id}`).get()).exists) offered.push(e);
  }
  return offered;
}

describe("expert matching", () => {
  before(async () => {
    db = getFirestore();
    await expert("exp_near", {latitude: 9.03, longitude: 7.49}); // ~11 km away
    await expert("exp_lagos", {latitude: 6.5244, longitude: 3.3792}); // ~530 km away
    await expert("exp_nowhere", null); // never set a location
  });
  after(() => fft.cleanup());

  it("offers an online session to every expert in the field, wherever they are", async () => {
    assert.deepEqual(await offeredTo("match_online", "online"), ["exp_near", "exp_lagos", "exp_nowhere"]);
    const r = (await db.collection("consultationRequests").doc("match_online").get()).data();
    assert.equal(r?.notifiedExpertsCount, 3);
  });

  it("offers an in-person session only to experts within 15 km", async () => {
    assert.deepEqual(await offeredTo("match_physical", "physical"), ["exp_near"]);
  });
});
