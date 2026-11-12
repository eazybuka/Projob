import {FieldValue, getFirestore, type DocumentData} from "firebase-admin/firestore";
import * as logger from "firebase-functions/logger";
import {onDocumentUpdated} from "firebase-functions/v2/firestore";
import {sendInAppNotificationAndPush} from "./shared/notifications.js";
import {expertPrivateRef, splitExpertUpdate} from "./shared/expert-private.js";

// =============================================================================
// VERIFICATION REVIEW
//
// Every application lives in verification/{id}, one document per application:
//   type "identity_kyc"  identity check (ID, proof of address, photo, phone).
//                        Done once per account; it is what makes a seller
//                        "Verified" on the marketplace (users.verified).
//   type "expert"        a field-expert application for one field. It carries
//                        only expert material (field, certificates, bio,
//                        video); identity comes from the KYC above.
//   type "service" / unset  on-demand service provider (paused for launch).
//
// An admin changes an application's status in the admin app. This trigger is
// the only place the outcome is applied, so the trusted fields it writes
// (users.verified/kycStatus, field-experts.expertise/verified,
// services.verifiedServices) are server-only in firestore.rules.
//
// An approved expert goes live only once their KYC is approved too. If the
// admin approves the expert application first, it waits (awaitingKyc) and is
// applied when the KYC approval lands.
// =============================================================================

const db = () => getFirestore();

export interface ExpertiseRef {
  id: string;
  name: string;
}

interface Identified {
  id: string;
}

type Status = "approved" | "rejected" | "pending" | string;

/**
 * Add or replace items by id, keeping order (existing first, then new ones).
 * @param {T[] | undefined} existing Current items.
 * @param {T[] | undefined} incoming Items to add or replace.
 * @return {T[]} The merged list.
 */
export function mergeById<T extends Identified>(existing: T[] | undefined, incoming: T[] | undefined): T[] {
  const out = [...(existing || [])];
  for (const item of incoming || []) {
    if (!item?.id) continue;
    const i = out.findIndex((e) => e?.id === item.id);
    if (i === -1) out.push(item);
    else out[i] = item;
  }
  return out;
}

/**
 * Drop items whose id is in `ids`.
 * @param {T[] | undefined} existing Current items.
 * @param {string[]} ids Ids to remove.
 * @return {T[]} The remaining items.
 */
export function removeById<T extends Identified>(existing: T[] | undefined, ids: string[]): T[] {
  return (existing || []).filter((e) => !ids.includes(e?.id));
}

/**
 * Whether the user's identity is verified. Accounts approved before KYC
 * existed have users.verified but no kycStatus; they count as verified.
 * @param {DocumentData | undefined} user The users/{uid} data.
 * @return {boolean} True if KYC is approved.
 */
export function kycApproved(user: DocumentData | undefined): boolean {
  if (!user) return false;
  if (user.kycStatus) return user.kycStatus === "approved";
  return user.verified === true;
}

/**
 * Whether an expert application carries its own approved government ID
 * (applications made before identity moved to a separate KYC).
 * @param {DocumentData} app The verification document.
 * @return {boolean} True if it includes an approved government ID.
 */
export function carriesOwnIdentity(app: DocumentData): boolean {
  const id = app.documents?.governmentId;
  return Boolean(id?.url) && id?.status === "approved";
}

/**
 * The fields-experts/{uid} update an approved expert application makes.
 * @param {DocumentData} expert Current field-experts/{uid} data (may be empty).
 * @param {DocumentData} app The approved verification document.
 * @param {string} appId Its document id.
 * @return {DocumentData} Fields to merge into field-experts/{uid}.
 */
export function expertApprovalUpdate(expert: DocumentData, app: DocumentData, appId: string): DocumentData {
  const field: ExpertiseRef | null = app.expertise?.id ?
    {id: app.expertise.id, name: app.expertise.name || ""} :
    null;
  // Certificate ids ("cert-1") repeat across applications, so key them by application.
  const certifications = (app.certifications || [])
    .filter(Boolean)
    .map((c: DocumentData) => ({...c, id: `${appId}:${c.id}`, applicationId: appId, expertiseId: field?.id || null}));
  const subcategories = (app.subcategories || []).map((s: DocumentData) => ({...s, expertiseId: field?.id || null}));
  const consultationCategories = (app.consultationCategories || []).map((c: DocumentData) => ({
    ...c, expertiseId: field?.id || null,
  }));

  const pending: ExpertiseRef[] = expert.pendingExpertise || [];
  const pendingLeft = field ? pending.filter((p) => p.id !== field.id) : pending;

  return {
    userId: app.userId,
    verified: true,
    verifying: pendingLeft.length > 0,
    awaitingKyc: false,
    expertise: mergeById(expert.expertise, field ? [field] : []),
    pendingExpertise: pendingLeft,
    subcategories: mergeById(expert.subcategories, subcategories),
    certifications: mergeById(expert.certifications, certifications),
    consultationCategories: mergeById(expert.consultationCategories, consultationCategories),
    offersConsultation: expert.offersConsultation === true || app.offersConsultation === true,
    bio: app.bio || expert.bio || "",
    education: app.education ?? expert.education ?? null,
    videoUrl: app.videoUrl || expert.videoUrl || "",
    userName: app.userName || expert.userName || "",
    ...(app.phoneNumber ? {phoneNumber: app.phoneNumber} : {}),
    verificationDocId: appId,
  };
}

/**
 * The field-experts/{uid} update when an expert application is rejected or
 * an approval is revoked.
 * @param {DocumentData} expert Current field-experts/{uid} data.
 * @param {DocumentData} app The verification document.
 * @param {boolean} wasApplied Whether this application had gone live.
 * @return {DocumentData} Fields to merge into field-experts/{uid}.
 */
export function expertRejectionUpdate(expert: DocumentData, app: DocumentData, wasApplied: boolean): DocumentData {
  const fieldId: string | undefined = app.expertise?.id;
  const pendingLeft = removeById(expert.pendingExpertise, fieldId ? [fieldId] : []);
  const update: DocumentData = {
    pendingExpertise: pendingLeft,
    verifying: pendingLeft.length > 0,
    awaitingKyc: false,
  };
  if (wasApplied && fieldId) {
    const expertise = removeById(expert.expertise, [fieldId]);
    update.expertise = expertise;
    update.subcategories = (expert.subcategories || []).filter((s: DocumentData) => s?.expertiseId !== fieldId);
    update.consultationCategories = (expert.consultationCategories || [])
      .filter((c: DocumentData) => c?.expertiseId !== fieldId);
    if (expertise.length === 0) {
      update.verified = false;
      update.offersConsultation = false;
    }
  }
  return update;
}

const notify = (uid: string, title: string, body: string, link: string) =>
  sendInAppNotificationAndPush(uid, {title, body, category: "system", type: "verification", link})
    .catch((err) => logger.error("❌ verification notify error:", err));

/**
 * Put an approved expert application live on field-experts/{uid}.
 * @param {string} uid The expert.
 * @param {string} appId The verification document id.
 * @param {DocumentData} app Its data.
 * @return {Promise<void>}
 */
async function applyExpertApproval(uid: string, appId: string, app: DocumentData): Promise<void> {
  const expertRef = db().collection("field-experts").doc(uid);
  const appRef = db().collection("verification").doc(appId);
  const privateRef = expertPrivateRef(uid, db());
  await db().runTransaction(async (tx) => {
    const [expertSnap, appSnap, privateSnap] = await Promise.all([tx.get(expertRef), tx.get(appRef), tx.get(privateRef)]);
    if (appSnap.get("appliedAt")) return; // already live
    // Certificates and the phone number are private: merge against the private
    // doc's copy and write them there, not on the public profile.
    const update = expertApprovalUpdate({...(expertSnap.data() || {}), ...(privateSnap.data() || {})}, app, appId);
    const {publicPart, privatePart} = splitExpertUpdate(update);
    tx.set(expertRef, {
      ...publicPart,
      verifiedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      ...(expertSnap.exists ? {} : {createdAt: FieldValue.serverTimestamp()}),
    }, {merge: true});
    if (Object.keys(privatePart).length > 0) {
      tx.set(privateRef, {...privatePart, updatedAt: FieldValue.serverTimestamp()}, {merge: true});
    }
    tx.update(appRef, {appliedAt: FieldValue.serverTimestamp(), awaitingKyc: false});
  });
  await notify(uid, "You're a verified field expert",
    `Your ${app.expertise?.name || "expert"} application is approved. Clients can now book consultations with you.`,
    "/field-experts");
}

/**
 * Apply every approved expert application still waiting on KYC.
 * @param {string} uid The expert.
 * @return {Promise<number>} How many went live.
 */
export async function releaseWaitingExpertApplications(uid: string): Promise<number> {
  const snap = await db().collection("verification")
    .where("userId", "==", uid)
    .where("type", "==", "expert")
    .where("status", "==", "approved")
    .get();
  const waiting = snap.docs.filter((d) => !d.get("appliedAt"));
  for (const d of waiting) await applyExpertApproval(uid, d.id, d.data());
  return waiting.length;
}

/**
 * Apply a KYC decision to users/{uid}.
 * @param {string} uid The applicant.
 * @param {string} appId The verification document id.
 * @param {DocumentData} after Its data now.
 * @param {DocumentData} before Its data before the change.
 * @return {Promise<void>}
 */
async function onKyc(uid: string, appId: string, after: DocumentData, before: DocumentData): Promise<void> {
  const userRef = db().collection("users").doc(uid);
  if (after.status === "approved") {
    // users.verified drives the marketplace "Verified seller" badge
    // (syncSellerVerification) and the provider-verified email.
    await userRef.set({
      kycStatus: "approved",
      kycApprovedAt: FieldValue.serverTimestamp(),
      kycApplicationId: appId,
      kycRejectionNotes: FieldValue.delete(),
      verified: true,
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
    await notify(uid, "Identity verified",
      "Your identity is verified. Your store now shows the Verified badge and you can apply as a field expert.",
      "/dashboard");
    const released = await releaseWaitingExpertApplications(uid);
    if (released) logger.log(`onVerificationReviewed: released ${released} expert application(s) for ${uid}`);
    return;
  }
  if (after.status === "rejected") {
    const wasApproved = before.status === "approved";
    await userRef.set({
      kycStatus: "rejected",
      kycRejectionNotes: after.rejectionNotes || null,
      // Revoking an approved KYC takes the badge away too.
      ...(wasApproved ? {verified: false} : {}),
      updatedAt: FieldValue.serverTimestamp(),
    }, {merge: true});
    await notify(uid, "Identity check needs attention",
      after.rejectionNotes ?
        `We couldn't verify your identity: ${after.rejectionNotes}. Please resubmit.` :
        "We couldn't verify your identity. Please check your documents and resubmit.",
      "/dashboard/verify");
  }
}

/**
 * Apply an expert application decision to field-experts/{uid}.
 * @param {string} uid The applicant.
 * @param {string} appId The verification document id.
 * @param {DocumentData} after Its data now.
 * @param {DocumentData} before Its data before the change.
 * @return {Promise<void>}
 */
async function onExpert(uid: string, appId: string, after: DocumentData, before: DocumentData): Promise<void> {
  const expertRef = db().collection("field-experts").doc(uid);
  if (after.status === "approved") {
    const user = (await db().collection("users").doc(uid).get()).data();
    if (carriesOwnIdentity(after) && !kycApproved(user)) {
      // Applications from before KYC was split out included the ID documents the
      // admin just approved, so they count as the person's identity check.
      await db().collection("users").doc(uid).set({
        kycStatus: "approved",
        kycApprovedAt: FieldValue.serverTimestamp(),
        kycApplicationId: appId,
        verified: true,
        updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
      await applyExpertApproval(uid, appId, after);
    } else if (kycApproved(user)) {
      await applyExpertApproval(uid, appId, after);
    } else {
      await Promise.all([
        db().collection("verification").doc(appId).update({awaitingKyc: true}),
        expertRef.set({awaitingKyc: true, updatedAt: FieldValue.serverTimestamp()}, {merge: true}),
      ]);
      await notify(uid, "Expert application approved",
        "Your expert application is approved. It goes live as soon as your identity check is approved.",
        "/dashboard/verify");
    }
    return;
  }
  if (after.status === "rejected") {
    const wasApplied = before.status === "approved" && Boolean(before.appliedAt);
    await db().runTransaction(async (tx) => {
      const snap = await tx.get(expertRef);
      const update = expertRejectionUpdate(snap.data() || {}, after, wasApplied);
      tx.set(expertRef, {...update, updatedAt: FieldValue.serverTimestamp()}, {merge: true});
      if (wasApplied) tx.update(db().collection("verification").doc(appId), {appliedAt: FieldValue.delete()});
    });
    await notify(uid, "Expert application not approved",
      after.rejectionNotes ?
        `Your ${after.expertise?.name || "expert"} application wasn't approved: ${after.rejectionNotes}` :
        `Your ${after.expertise?.name || "expert"} application wasn't approved. You can update it and apply again.`,
      "/field-experts");
  }
}

/**
 * Apply a service-provider decision to services/{uid}.
 * @param {string} uid The applicant.
 * @param {DocumentData} after The verification data now.
 * @param {DocumentData} before Its data before the change.
 * @return {Promise<void>}
 */
async function onService(uid: string, after: DocumentData, before: DocumentData): Promise<void> {
  const service = after.service;
  const servicesRef = db().collection("services").doc(uid);
  if (after.status === "approved") {
    if (service?.id) {
      await db().runTransaction(async (tx) => {
        const snap = await tx.get(servicesRef);
        const verifiedServices = mergeById(snap.get("verifiedServices"), [{
          id: service.id,
          name: service.name || "",
          subcategories: after.subcategories || [],
          verifiedAt: new Date(),
        }]);
        tx.set(servicesRef, {
          userId: uid, verified: true, verifying: false, verifiedServices, updatedAt: FieldValue.serverTimestamp(),
        }, {merge: true});
      });
    }
    // A service approval vets the person too (the service form collects ID).
    await db().collection("users").doc(uid).set({verified: true, updatedAt: FieldValue.serverTimestamp()}, {merge: true});
    return;
  }
  if (after.status === "rejected" && before.status === "approved" && service?.id) {
    await db().runTransaction(async (tx) => {
      const snap = await tx.get(servicesRef);
      const verifiedServices = removeById(snap.get("verifiedServices"), [service.id]);
      tx.set(servicesRef, {
        verifiedServices, verified: verifiedServices.length > 0, updatedAt: FieldValue.serverTimestamp(),
      }, {merge: true});
    });
  }
}

export const onVerificationReviewed = onDocumentUpdated(
  {document: "verification/{appId}", region: "us-central1"},
  async (event) => {
    const before = event.data?.before?.data();
    const after = event.data?.after?.data();
    if (!before || !after) return;
    const status: Status = after.status;
    if (status === before.status || (status !== "approved" && status !== "rejected")) return;
    const uid: string | undefined = after.userId;
    if (!uid) return;

    try {
      if (after.type === "identity_kyc") await onKyc(uid, event.params.appId, after, before);
      else if (after.type === "expert") await onExpert(uid, event.params.appId, after, before);
      else await onService(uid, after, before);
      logger.log(`onVerificationReviewed: ${after.type || "service"} ${event.params.appId} -> ${status} for ${uid}`);
    } catch (err) {
      logger.error("❌ onVerificationReviewed error:", err);
    }
  }
);
