// Private expert data stays off the public field-experts profile.
// Pure: run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import * as admin from "firebase-admin";
import {hasPrivateFields, mergeEntries, planPrivateMove, splitExpertUpdate} from "../src/shared/expert-private.js";
import {expertApprovalUpdate} from "../src/verification-review.js";

const booking = {bookingId: "b1", userName: "Ada", address: "1 Home St", contactNumber: "+2348000000000"};

describe("private expert fields", () => {
  it("are spotted on a public profile, and a clean profile passes", () => {
    assert.equal(hasPrivateFields({userName: "Tolu", upcomingConsultations: [booking]}), true);
    assert.equal(hasPrivateFields({userName: "Tolu", amountEarned: 0}), true);
    assert.equal(hasPrivateFields({userName: "Tolu", expertise: [], rating: 5}), false);
  });

  it("move bookings into the private doc without duplicating ones already there", () => {
    const b2 = {...booking, bookingId: "b2"};
    const {privateUpdate, publicDeletes} = planPrivateMove(
      {userName: "Tolu", upcomingConsultations: [booking, b2], phoneNumber: "+2347000000000"},
      {upcomingConsultations: [booking]},
    );
    assert.deepEqual(privateUpdate.upcomingConsultations, [booking, b2]);
    assert.equal(privateUpdate.phoneNumber, "+2347000000000");
    assert.deepEqual(publicDeletes.sort(), ["phoneNumber", "upcomingConsultations"]);
  });

  it("drop old empty seeds instead of copying them", () => {
    const {privateUpdate, publicDeletes} = planPrivateMove(
      {amountEarned: 0, bookings: [], completedConsultations: [], upcomingExams: [], completedExams: []}, {},
    );
    assert.deepEqual(privateUpdate, {});
    assert.equal(publicDeletes.length, 5);
  });

  it("merge entries by booking or request id", () => {
    assert.deepEqual(mergeEntries([{requestId: "r1"}], [{requestId: "r1", x: 1}, {requestId: "r2"}]), [{requestId: "r1"}, {requestId: "r2"}]);
  });

  it("split an approval so the phone, certificates and application id go private", () => {
    const update = expertApprovalUpdate({}, {
      userId: "E", userName: "Tolu", phoneNumber: "+2347000000000",
      expertise: {id: "law", name: "Law"}, certifications: [{id: "cert-1", name: "Bar"}],
    }, "app1");
    const {publicPart, privatePart} = splitExpertUpdate(update);
    assert.equal(privatePart.phoneNumber, "+2347000000000");
    assert.equal(privatePart.verificationDocId, "app1");
    assert.equal(privatePart.certifications.length, 1);
    assert.equal(publicPart.userName, "Tolu");
    assert.deepEqual(publicPart.expertise, [{id: "law", name: "Law"}]);
    for (const f of ["phoneNumber", "certifications", "verificationDocId"]) {
      assert.ok(publicPart[f] instanceof admin.firestore.FieldValue, `${f} is deleted from the public profile`);
    }
  });
});
