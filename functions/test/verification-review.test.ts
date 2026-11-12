// How an approved/rejected verification application changes the expert
// profile. Pure functions, no emulator: run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import {
  carriesOwnIdentity, expertApprovalUpdate, expertRejectionUpdate, kycApproved, mergeById, removeById,
} from "../src/verification-review.js";

const plumbing = {id: "plumbing", name: "Plumbing"};
const tiling = {id: "tiling", name: "Tiling"};

const app = {
  userId: "u1",
  userName: "Ada",
  expertise: tiling,
  subcategories: [{id: "floor", name: "Floor tiling", subServices: []}],
  certifications: [{id: "cert-1", name: "Tiling cert", documentUrl: "https://x"}],
  offersConsultation: true,
  consultationCategories: [{id: "floor", name: "Floor tiling", offersConsultation: true, subServices: []}],
  bio: "Tiler",
  videoUrl: "https://youtu.be/x",
};

describe("mergeById / removeById", () => {
  it("adds new items and replaces ones with the same id", () => {
    assert.deepEqual(mergeById([plumbing], [tiling, {id: "plumbing", name: "Plumbing 2"}]),
      [{id: "plumbing", name: "Plumbing 2"}, tiling]);
    assert.deepEqual(mergeById(undefined, [tiling]), [tiling]);
  });

  it("removes by id", () => {
    assert.deepEqual(removeById([plumbing, tiling], ["plumbing"]), [tiling]);
    assert.deepEqual(removeById(undefined, ["x"]), []);
  });
});

describe("kycApproved", () => {
  it("uses kycStatus when present", () => {
    assert.equal(kycApproved({kycStatus: "approved"}), true);
    assert.equal(kycApproved({kycStatus: "pending", verified: true}), false);
  });

  it("treats accounts verified before KYC existed as approved", () => {
    assert.equal(kycApproved({verified: true}), true);
    assert.equal(kycApproved({}), false);
    assert.equal(kycApproved(undefined), false);
  });
});

describe("carriesOwnIdentity", () => {
  it("is true only for older applications with an approved government ID", () => {
    assert.equal(carriesOwnIdentity({documents: {governmentId: {url: "https://x", status: "approved"}}}), true);
    assert.equal(carriesOwnIdentity({documents: {governmentId: {url: "https://x", status: "pending"}}}), false);
    assert.equal(carriesOwnIdentity({documents: {}}), false);
    assert.equal(carriesOwnIdentity({}), false);
  });
});

describe("expertApprovalUpdate", () => {
  it("adds the field to an existing expert without losing the old one", () => {
    const existing = {
      expertise: [plumbing],
      pendingExpertise: [tiling],
      subcategories: [{id: "pipes", expertiseId: "plumbing"}],
      certifications: [{id: "old:cert-1"}],
      offersConsultation: false,
    };
    const u = expertApprovalUpdate(existing, app, "app2");
    assert.deepEqual(u.expertise, [plumbing, tiling]);
    assert.deepEqual(u.pendingExpertise, []);
    assert.equal(u.verifying, false);
    assert.equal(u.verified, true);
    assert.equal(u.offersConsultation, true);
    assert.deepEqual(u.subcategories.map((s: {id: string}) => s.id), ["pipes", "floor"]);
    assert.deepEqual(u.certifications.map((c: {id: string}) => c.id), ["old:cert-1", "app2:cert-1"]);
    assert.equal(u.consultationCategories[0].expertiseId, "tiling");
  });

  it("stays 'verifying' while another field is still pending", () => {
    const u = expertApprovalUpdate({pendingExpertise: [plumbing, tiling]}, app, "a");
    assert.deepEqual(u.pendingExpertise, [plumbing]);
    assert.equal(u.verifying, true);
  });

  it("is idempotent for the same application", () => {
    const once = expertApprovalUpdate({}, app, "a");
    const twice = expertApprovalUpdate(once, app, "a");
    assert.deepEqual(twice.expertise, once.expertise);
    assert.deepEqual(twice.certifications, once.certifications);
  });
});

describe("expertRejectionUpdate", () => {
  it("clears a pending field and leaves the live ones alone", () => {
    const u = expertRejectionUpdate({expertise: [plumbing], pendingExpertise: [tiling]}, app, false);
    assert.deepEqual(u.pendingExpertise, []);
    assert.equal(u.verifying, false);
    assert.equal(u.expertise, undefined);
    assert.equal(u.verified, undefined);
  });

  it("revoking a live field removes it, and unverifies when none are left", () => {
    const live = expertApprovalUpdate({}, app, "a");
    const u = expertRejectionUpdate(live, app, true);
    assert.deepEqual(u.expertise, []);
    assert.deepEqual(u.subcategories, []);
    assert.equal(u.verified, false);
    assert.equal(u.offersConsultation, false);

    const two = expertApprovalUpdate({expertise: [plumbing]}, app, "a");
    const v = expertRejectionUpdate(two, app, true);
    assert.deepEqual(v.expertise, [plumbing]);
    assert.equal(v.verified, undefined);
  });
});
