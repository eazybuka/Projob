// =============================================================================
// PUBLIC PROVIDER PROFILES
//
// publicProfiles/{uid} is what everyone (guests included) sees about a
// provider on their profile page. users/{uid} can't be that: it holds email,
// phone, exact location and KYC data, and rules can't hide single fields.
//
// syncPublicProfile copies a fixed whitelist from users/{uid} whenever it
// changes, and only writes when a public value actually changed (most user
// writes are location pings and settings). Clients never write the record.
// runIndexBackfill({only: "publicProfiles"}) builds it for existing providers.
// =============================================================================

import * as admin from "firebase-admin";
import * as logger from "firebase-functions/logger";
import {onDocumentWritten} from "firebase-functions/v2/firestore";
import type {DocumentData} from "firebase-admin/firestore";

const db = () => admin.firestore();

export const PUBLIC_PROFILES = "publicProfiles";
export const BIO_MAX = 500;
export const PLACE_MAX = 60;
export const NAME_MAX = 80;
export const CONTACT_HIDDEN = "[contact hidden]";

/** The public record, minus updatedAt (set on write). */
export interface PublicProfile {
  displayName: string;
  photoURL: string;
  coverImage: string;
  bio: string;
  city: string;
  state: string;
  verified: boolean;
  memberSince: admin.firestore.Timestamp | null;
  /** Days the seller needs to ship after accepting (spec 0009), for "Arrives by" dates; null when unset. */
  handlingDays: number | null;
}

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

const cut = (s: string, max: number): string => (s.length > max ? s.slice(0, max).trimEnd() : s);

/** Only http(s) links are shown as images. */
const imageUrl = (v: unknown): string => {
  const s = text(v);
  return /^https:\/\//i.test(s) ? s : "";
};

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
// A run of digits that may contain spaces, dots, dashes or brackets, with an
// optional leading +. Counted as a phone number when it has 10 to 15 digits
// (080..., +234..., 234 803 ..., 0803-123-4567).
const PHONE_RUN_RE = /\+?\(?\d[\d\s().-]{7,}\d/g;

/**
 * Replace email addresses and phone numbers with a marker, so buyers keep to
 * the in-app chat (and escrow). Years, prices and short numbers are kept.
 * @param {string} input Free text.
 * @return {string} The text with contact details hidden.
 */
export function maskContacts(input: string): string {
  return input
    .replace(EMAIL_RE, CONTACT_HIDDEN)
    .replace(PHONE_RUN_RE, (run) => {
      const digits = run.replace(/\D/g, "").length;
      return digits >= 10 && digits <= 15 ? CONTACT_HIDDEN : run;
    });
}

/**
 * Tidy a bio: drop control characters, collapse blank-line runs, hide
 * contact details and cap the length.
 * @param {unknown} raw The provider's bio.
 * @return {string} The public bio.
 */
export function cleanBio(raw: unknown): string {
  const s = text(raw)
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
  return cut(maskContacts(s), BIO_MAX);
}

/**
 * The public record for a user, or null when they shouldn't have one
 * (not a provider). Copies only whitelisted fields.
 * @param {DocumentData | undefined} user users/{uid} data.
 * @return {PublicProfile | null} The record.
 */
export function publicProfileFrom(user: DocumentData | undefined): PublicProfile | null {
  if (!user || user.role !== "provider") return null;

  const fullName = [text(user.firstName), text(user.lastName)].filter(Boolean).join(" ");
  const displayName = text(user.businessName) || fullName || text(user.fullName) || text(user.name);

  const createdAt = user.createdAt;
  const memberSince = createdAt instanceof admin.firestore.Timestamp ? createdAt : null;

  return {
    displayName: cut(displayName, NAME_MAX),
    photoURL: imageUrl(user.photoURL) || imageUrl(user.profileImage),
    coverImage: imageUrl(user.coverImage),
    bio: cleanBio(user.publicBio),
    city: cut(text(user.publicCity), PLACE_MAX),
    state: cut(text(user.publicState), PLACE_MAX),
    verified: user.verified === true,
    memberSince,
    handlingDays: Number.isInteger(user.handlingDays) && user.handlingDays >= 0 && user.handlingDays <= 30 ? user.handlingDays : null,
  };
}

const millis = (t: unknown): number | null =>
  t instanceof admin.firestore.Timestamp ? t.toMillis() : null;

/**
 * Whether the stored record already shows these values.
 * @param {DocumentData | undefined} stored publicProfiles/{uid} data.
 * @param {PublicProfile} next The record as it should be.
 * @return {boolean} True when nothing needs writing.
 */
export function sameProfile(stored: DocumentData | undefined, next: PublicProfile): boolean {
  if (!stored) return false;
  return (
    stored.displayName === next.displayName &&
    stored.photoURL === next.photoURL &&
    stored.coverImage === next.coverImage &&
    stored.bio === next.bio &&
    stored.city === next.city &&
    stored.state === next.state &&
    stored.verified === next.verified &&
    millis(stored.memberSince) === millis(next.memberSince) &&
    (stored.handlingDays ?? null) === next.handlingDays
  );
}

/**
 * Bring publicProfiles/{uid} in line with users/{uid}: write it when a public
 * value changed, delete it when the user isn't a provider any more.
 * @param {string} uid The user.
 * @param {DocumentData | undefined} user Their users doc (undefined if deleted).
 * @return {Promise<"written" | "deleted" | "unchanged">} What happened.
 */
export async function syncProfile(uid: string, user: DocumentData | undefined): Promise<"written" | "deleted" | "unchanged"> {
  const ref = db().collection(PUBLIC_PROFILES).doc(uid);
  const next = publicProfileFrom(user);
  const stored = await ref.get();

  if (!next) {
    if (!stored.exists) return "unchanged";
    await ref.delete();
    return "deleted";
  }
  if (sameProfile(stored.data(), next)) return "unchanged";
  await ref.set({...next, updatedAt: admin.firestore.FieldValue.serverTimestamp()});
  return "written";
}

export const syncPublicProfile = onDocumentWritten(
  {document: "users/{userId}", region: "us-central1"},
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    // Not a provider before or after: nothing public to keep.
    if (before?.role !== "provider" && after?.role !== "provider") return;
    try {
      const result = await syncProfile(event.params.userId, after);
      if (result !== "unchanged") logger.log(`syncPublicProfile: ${event.params.userId} ${result}`);
    } catch (err) {
      logger.error("❌ syncPublicProfile error:", err);
    }
  }
);

const BACKFILL_PAGE = 300;

/**
 * Build or refresh the public record of every provider. Safe to run again.
 * @return {Promise<{scanned: number, written: number}>} What was done.
 */
export async function backfillPublicProfiles(): Promise<{scanned: number; written: number}> {
  let scanned = 0;
  let written = 0;
  let last: FirebaseFirestore.QueryDocumentSnapshot | null = null;
  for (;;) {
    let q = db().collection("users")
      .where("role", "==", "provider")
      .orderBy(admin.firestore.FieldPath.documentId())
      .limit(BACKFILL_PAGE);
    if (last) q = q.startAfter(last);
    const page = await q.get();
    if (page.empty) break;
    for (const doc of page.docs) {
      scanned++;
      try {
        if ((await syncProfile(doc.id, doc.data())) === "written") written++;
      } catch (e) {
        logger.error(`Backfill publicProfiles/${doc.id} failed:`, e);
      }
    }
    last = page.docs[page.docs.length - 1];
    if (page.size < BACKFILL_PAGE) break;
  }
  return {scanned, written};
}
