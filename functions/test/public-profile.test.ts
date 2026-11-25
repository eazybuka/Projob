// Public provider profiles: only whitelisted, cleaned fields leave users/{uid}.
// Pure: run with `npm run test:unit`.
import {describe, it} from "node:test";
import assert from "node:assert/strict";
import * as admin from "firebase-admin";
import {
  BIO_MAX,
  CONTACT_HIDDEN,
  cleanBio,
  maskContacts,
  publicProfileFrom,
  sameProfile,
} from "../src/public-profile.js";

const joined = admin.firestore.Timestamp.fromMillis(Date.UTC(2025, 2, 14));

const provider = {
  role: "provider",
  userId: "u1",
  firstName: "Ada",
  lastName: "Okafor",
  businessName: "Ada Gadgets",
  email: "ada@example.com",
  phoneNumber: "+2348031234567",
  phoneVerified: true,
  gender: "female",
  referralCode: "ADA1",
  location: new admin.firestore.GeoPoint(6.6, 3.35),
  locationGeohash: "s14abc",
  kycStatus: "approved",
  kycApplicationId: "app1",
  verified: true,
  photoURL: "https://cdn.example.com/ada.jpg",
  coverImage: "https://cdn.example.com/cover.jpg",
  publicBio: "  Phones, laptops and repairs.  ",
  publicCity: " Ikeja ",
  publicState: "Lagos",
  createdAt: joined,
  fcmToken: "tok",
};

describe("publicProfileFrom", () => {
  it("copies only the public whitelist", () => {
    const p = publicProfileFrom(provider);
    assert.deepEqual(Object.keys(p!).sort(), [
      "bio", "city", "coverImage", "displayName", "handlingDays", "memberSince", "photoURL", "state", "verified",
    ]);
    assert.deepEqual({...p, memberSince: p!.memberSince?.toMillis()}, {
      displayName: "Ada Gadgets",
      photoURL: "https://cdn.example.com/ada.jpg",
      coverImage: "https://cdn.example.com/cover.jpg",
      bio: "Phones, laptops and repairs.",
      city: "Ikeja",
      state: "Lagos",
      verified: true,
      memberSince: joined.toMillis(),
      handlingDays: null,
    });
    assert.equal(publicProfileFrom({...provider, handlingDays: 3})!.handlingDays, 3);
    assert.equal(publicProfileFrom({...provider, handlingDays: 99})!.handlingDays, null);
    const json = JSON.stringify(p);
    for (const secret of ["ada@example.com", "8031234567", "ADA1", "s14abc", "approved", "app1", "female", "tok"]) {
      assert.equal(json.includes(secret), false, secret);
    }
  });

  it("is null for anyone who isn't a provider", () => {
    assert.equal(publicProfileFrom({...provider, role: "client"}), null);
    assert.equal(publicProfileFrom({...provider, role: undefined}), null);
    assert.equal(publicProfileFrom(undefined), null);
  });

  it("names the provider by store name, then full name, then older name fields", () => {
    assert.equal(publicProfileFrom({...provider, businessName: "  "})!.displayName, "Ada Okafor");
    assert.equal(publicProfileFrom({role: "provider", lastName: "Okafor"})!.displayName, "Okafor");
    assert.equal(publicProfileFrom({role: "provider", fullName: "Ada O"})!.displayName, "Ada O");
    assert.equal(publicProfileFrom({role: "provider"})!.displayName, "");
  });

  it("fills empty values and keeps only https images", () => {
    const p = publicProfileFrom({role: "provider", photoURL: "javascript:alert(1)", profileImage: "https://x/p.png", coverImage: 5})!;
    assert.equal(p.photoURL, "https://x/p.png");
    assert.equal(p.coverImage, "");
    assert.equal(p.bio, "");
    assert.equal(p.city, "");
    assert.equal(p.verified, false);
    assert.equal(p.memberSince, null);
  });

  it("caps the bio and place names", () => {
    const p = publicProfileFrom({...provider, publicBio: "a".repeat(800), publicCity: "c".repeat(90)})!;
    assert.equal(p.bio.length, BIO_MAX);
    assert.equal(p.city.length, 60);
  });
});

describe("maskContacts", () => {
  it("hides Nigerian phone numbers in their usual shapes", () => {
    for (const phone of ["08031234567", "+2348031234567", "234 803 123 4567", "0803-123-4567", "(0803) 123 4567", "0803.123.4567"]) {
      assert.equal(maskContacts(`Call ${phone} today`), `Call ${CONTACT_HIDDEN} today`, phone);
    }
  });

  it("hides email addresses", () => {
    assert.equal(maskContacts("Write to ada.o+shop@mail.example.ng now"), `Write to ${CONTACT_HIDDEN} now`);
  });

  it("keeps years, prices and short numbers", () => {
    const text = "Since 2015, 500+ repairs, from ₦25,000. Shop 12, Plaza 3.";
    assert.equal(maskContacts(text), text);
  });
});

describe("cleanBio", () => {
  it("drops control characters and collapses blank lines", () => {
    assert.equal(cleanBio("Hello\u0007 there\r\n\r\n\r\n\r\nBye  \n"), "Hello there\n\nBye");
  });

  it("masks contacts and ignores non-text", () => {
    assert.equal(cleanBio("WhatsApp 08031234567"), `WhatsApp ${CONTACT_HIDDEN}`);
    assert.equal(cleanBio(42), "");
  });
});

describe("sameProfile", () => {
  const next = publicProfileFrom(provider)!;

  it("is true when the stored record already matches", () => {
    const stored = {...next, memberSince: admin.firestore.Timestamp.fromMillis(joined.toMillis()), updatedAt: "whenever"};
    assert.equal(sameProfile(stored, next), true);
  });

  it("is false when any public value differs, or nothing is stored", () => {
    assert.equal(sameProfile(undefined, next), false);
    assert.equal(sameProfile({...next, bio: "old"}, next), false);
    assert.equal(sameProfile({...next, verified: false}, next), false);
    assert.equal(sameProfile({...next, memberSince: null}, next), false);
  });
});
