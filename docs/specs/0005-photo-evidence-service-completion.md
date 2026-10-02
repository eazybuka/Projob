# 0005. Photo Evidence for Service Completion and Approval

**Date**: 2026-09-30
**Status**: Proposed

## Summary

This feature adds mandatory photo evidence capture at two critical moments in the service lifecycle: when a provider marks a service complete, and when a user approves the completed service. Both parties must capture at least one photo before proceeding, stored in Firebase Storage with metadata for future dispute resolution. Photos are captured live via the device camera (never pre-existing images), with full-screen modal UI matching the app's emerald and green aesthetic. This creates an auditable, tamper-evident record of service delivery and acceptance.

## Context

Service disputes on the platform occur when a user claims work was not performed to standard, or a provider disputes a negative review. Without photo evidence, the platform has no objective proof of what was actually delivered. The current system relies on text descriptions and images uploaded during dispute rebuttal only after a conflict has already emerged. By capturing photos at the moment of completion and approval, the evidence is contemporaneous, both parties are present (or just completed), and the record is created proactively rather than defensively.

This approach prevents two classes of fraud: a provider claiming they completed work when they didn't, and a user falsely disputing completed work to avoid payment. It also dramatically reduces the admin team's effort to arbitrate disputes by providing visual proof.

The decision to make photos mandatory (not optional) is load-bearing: an optional system would be gamed by bad actors. The requirement applies on both web and mobile platforms for consistency.

## Requirements

**User stories**:
- As a **provider**, I want to capture a photo before marking my service complete so that I have evidence the work was done and am protected from false claims.
- As a **user**, I want to capture a photo before approving the service so that I verify the work matches what I paid for and can dispute with evidence if it does not.
- As an **admin**, I want to view both provider and user photos when arbitrating a dispute so that I have objective proof of delivery and acceptance.

**Acceptance criteria**:
- **AC-1**: Provider service completion gate. When a provider clicks "Mark as Completed," a full-screen photo capture modal appears. The modal cannot be closed until at least 1 photo is captured. No status change proceeds without captured photos.
- **AC-2**: User approval photo gate. When a user clicks "Approve Service" after the provider marks complete, a full-screen photo capture modal appears. The modal cannot be closed until at least 1 photo is captured. Approval cannot proceed without photos.
- **AC-3**: Multi-photo support. Users may capture more than 1 photo, and any captured photo can be deleted and retaken before final approval. Once approval/completion is submitted, photos are locked and cannot be edited.
- **AC-4**: Photo metadata capture. Each photo records timestamp, device source (mobile camera vs web), and geolocation (latitude and longitude if available). Photos are captured in the sequence the user took them.
- **AC-5**: Firebase Storage persistence. Photos are uploaded to Firebase Storage at path orders/{orderId}/provider/{uid}/{timestamp}.jpg (provider) or orders/{orderId}/user/{uid}/{timestamp}.jpg (user). URLs are stored in Firestore on the order document in arrays: providerCompletionPhotos and userApprovalPhotos.
- **AC-6**: Camera permission handling. On first use, the app requests camera permission with a user friendly message. If denied, a modal explains the requirement and offers a retry button. If the user denies twice, approval/completion is blocked with a clear message to enable camera in device settings.
- **AC-7**: Photo upload sequencing. Photos are uploaded to Firebase Storage and URLs recorded in Firestore BEFORE the order status is updated. If any photo upload fails, the entire completion or approval operation fails and rolls back. No status change occurs.
- **AC-8**: Network resilience. If network is lost during photo upload, the operation queues for retry when online. Progress UI shows the pending state. Once connection returns, upload resumes automatically. User is not required to manually retry.
- **AC-9**: Mobile and web support. Photo capture works identically on mobile browsers and desktop web. On mobile, the camera hardware is used if available. On web, the browser webcam API is used. The UX is responsive and full-screen on both.
- **AC-10**: UI aesthetics. Photo capture modal is styled consistently with the easybuka app: emerald and green accent colors, rounded 3xl corners, sans serif typography, clear labeling. The modal feels like a native part of the app, not a third party widget.
- **AC-11**: Photo visibility and retention. Provider sees only their own completion photos. User sees only their own approval photos. Admin sees all. Photos are retained indefinitely if a dispute is filed. If no dispute is filed, photos are deleted 90 days after service approval.
- **AC-12**: No gallery uploads. Photo source is live camera capture only. Users cannot upload pre-existing photos from their gallery or device storage. This ensures evidence is contemporaneous and fresh.

## Options considered

### Option 1: Mandatory photo capture (recommended)

Both provider and user must capture at least 1 photo before service completion and approval are finalized. Photos locked after submission. Evidence is strong and contemporaneous. Implementation requires live camera modal flow and tight integration into status change Cloud Functions.

**Pros**:
- Strongest dispute prevention: objective visual proof of delivery and acceptance.
- Prevents fraud from both sides (provider claiming work done when it wasn't, user falsely disputing).
- Photos are fresh and contemporaneous, taken at the moment of completion.
- Both parties present (or just finished). Less room for pre-recorded or pre-taken images.

**Cons**:
- Friction for users: mandatory step adds delay to approval flow.
- Accessibility risk: users without camera access cannot approve. Mitigation needed.
- Storage cost: Firebase Storage grows with every completed service.
- Mobile only concern: some legacy web users may lack webcam access.

### Option 2: Optional photos with incentive

Photos are optional, but user can get a discount or badge if they opt in. Completion proceeds without photos if user skips.

**Pros**:
- No friction: users who want to complete quickly can skip.
- Voluntary participation: builds trust reputation for users who provide photos.
- Faster completion: those without camera access are unblocked.

**Cons**:
- Weak evidence: bad actors will never provide photos.
- Defeats the purpose: disputes still occur and are hard to arbitrate.
- Reputation gaming: incentives create perverse motivation.
- Not materially better than current system.

### Option 3: Delayed photo capture (within 24 hours)

Provider captures photo at completion (mandatory), but user can approve immediately OR capture their approval photo within 24 hours asynchronously.

**Pros**:
- Faster user approval: no modal delay.
- Flexibility: user can take approval photo later if time-pressed.
- Still creates provider evidence: at least one side has proof.

**Cons**:
- Weaker evidence: user photo 24 hours later is not contemporaneous.
- User may have modified the work or staged a photo.
- Harder to verify: time gap between completion and approval creates doubt.
- Asymmetric: provider has strong evidence, user does not.

## Decision

**Chosen option**: Option 1: Mandatory photo capture

Both provider and user must capture at least one photo before service completion and approval are finalized. Photos are live-captured (camera only, never gallery), stored immediately in Firebase, and locked after submission. This creates the strongest contemporaneous evidence and maximal friction for bad actors on both sides.

**Implementation skills**: `react-best-practices` (vercel-labs/agent-skills, apps/user/.agents/skills/vercel-react-best-practices/) · `shadcn` (apps/user/.agents/skills/shadcn/)

## Feature design

**Data model sketch**:

```
Order (Firestore doc: orders/{orderId})
├─ providerCompletionPhotos: Photo[] (array, required non-empty when status = "completed")
│  └─ Photo: {
│     url: string (Firebase Storage URL),
│     timestamp: number (milliseconds since epoch),
│     deviceSource: "mobile" | "web",
│     location: { latitude: number, longitude: number } | null,
│     sequenceNumber: number (1, 2, 3... in capture order)
│  }
├─ userApprovalPhotos: Photo[] (array, required non-empty when status = "approved")
│  └─ Photo: { url, timestamp, deviceSource, location, sequenceNumber }
├─ photoUploadError?: string (if upload fails, reason. Cleared on successful retry)
├─ orderStatus: "completed" | "approved" | "disputed"
└─ completedAt: timestamp (when provider marked complete)
```

**State transitions**:

```
service_started
  ├─ [provider clicks "Mark as Completed"]
  │  ├─ [photoModal opens: provider must capture >= 1 photo]
  │  ├─ [provider captures photo(s)]
  │  ├─ [photos upload to Firebase Storage]
  │  ├─ [URLs recorded in orders/{orderId}.providerCompletionPhotos]
  │  └─ orderStatus → "completed"
  │
  └─ [notification sent to user: "Service marked complete. Review and approve."]
     ├─ [user sees "Did you get the service?" card]
     ├─ [user clicks "Approve Service"]
     │  ├─ [photoModal opens: user must capture >= 1 photo]
     │  ├─ [user captures photo(s)]
     │  ├─ [photos upload to Firebase Storage]
     │  ├─ [URLs recorded in orders/{orderId}.userApprovalPhotos]
     │  └─ orderStatus → "approved"
     │
     └─ [user clicks "Report a problem" (dispute flow, not in this spec)]
        └─ orderStatus → "disputed"
```

**API surface**:

| Endpoint | Method | Key inputs | Key outputs | Auth | Key errors |
|---|---|---|---|---|---|
| /orders/{orderId}/uploadPhoto | POST | photo: Blob (base64), isProvider: bool | url: string, photoMetadata | bearer | 413 (file too large), 422 (invalid metadata), 503 (storage full) |
| /orders/{orderId}/updateOrderStatus | PATCH | newStatus: "completed" or "approved", photos: Photo[] | order: object | bearer | 409 (invalid state transition), 422 (no photos), 500 (storage failed) |

**Value sourcing**:

| Action | Value produced / displayed | Source |
|---|---|---|
| Photo capture modal opens | Modal is shown | Client-side logic, triggered by button click |
| User captures photo | Blob/File from camera | Browser MediaDevices API |
| Timestamp | milliseconds since epoch | Date.now() client-side, verified server-side |
| Device source | "mobile" or "web" | User-Agent detection or Capacitor plugin (mobile) vs web |
| Geolocation (lat/lng) | Coordinates if user grants permission | Browser Geolocation API (optional, may be null) |
| Photos uploaded | Firebase Storage URL | firebase.storage().ref().child(path).put(blob) |
| Photos recorded in Firestore | URLs plus metadata in arrays | Cloud Function updateOrderStatus writes to orders/{orderId}.providerCompletionPhotos[] and orders/{orderId}.userApprovalPhotos[] |
| Approval blocked | Boolean, prevents submission | Client validates photos array length > 0 before submission |
| Camera permission | Granted, Denied, or Not-Determined | MediaDevices.getUserMedia() promise result |

**Key invariants**:

- **Invariant 1**: providerCompletionPhotos array is never empty for any order in "completed" or "approved" status.
- **Invariant 2**: userApprovalPhotos array is never empty for any order in "approved" status.
- **Invariant 3**: All photo URLs in either array must point to valid Firebase Storage objects. Broken links are audit failures.
- **Invariant 4**: Photo timestamp must be within 10 minutes of the actual completion/approval time (server timestamp). Outliers indicate client clock skew or fraud.
- **Invariant 5**: A user cannot modify or delete photos after orderStatus transitions to "approved" or "disputed".

**Security model**:

- **Read**: Provider can read only their own providerCompletionPhotos for a given order. User can read only their own userApprovalPhotos. Admin (role: admin) can read all photos for all orders.
- **Write**: Photos are written by the Cloud Function updateOrderStatus, never directly by client. Client submits the photo Blob. Server uploads and stores the URL.
- **Permissions in Firestore rules**:
  ```
  allow read: if (request.auth.uid == resource.data.providerId && path(["providerCompletionPhotos"])) ||
              (request.auth.uid == resource.data.userId && path(["userApprovalPhotos"])) ||
              (get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == "admin");
  allow write: never (only Cloud Functions write).
  ```
- **Storage rules**:
  ```
  allow read: if request.auth.uid == resource.metadata.uid || get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == "admin";
  allow write: if request.auth.uid == resource.metadata.uid && resource.size < 10 * 1024 * 1024;
  ```
- **Compliance scope**: No PII or health data. Photos are visual evidence of service delivery. Storage is a business record, not personal data (unless photos incidentally capture PII from the work site, which is acceptable for evidence purposes). No special GDPR retention needed beyond the 90-day auto-delete for non-disputed orders.

**Configuration required**:

- VITE_FIREBASE_STORAGE_BUCKET: Firebase project's Cloud Storage bucket name (likely already configured). Used for photo upload paths.
- VITE_GEOLOCATION_ENABLED: boolean, default true. Allows disabling geolocation capture if privacy policy requires it.
- PHOTO_UPLOAD_TIMEOUT_MS: default 30000 (30 seconds). Timeout for single photo upload before retry queuing.
- PHOTO_MAX_SIZE_BYTES: default 10485760 (10 MB). Max single photo file size.
- PHOTO_RETENTION_DAYS: default 90. Days to retain photos if no dispute filed. Used by a scheduled Cloud Function to delete old photos.

**Critical test scenarios**:

- **Happy path (provider completion)**: Provider clicks "Mark as Completed" on a service in "service_started" status. Photo modal appears. Provider captures 1 photo. Photo is uploaded to Firebase. URL is recorded in orders/{orderId}.providerCompletionPhotos. Order status transitions to "completed". Push notification sent to user. Verifies AC-1, AC-3, AC-5, AC-7.

- **Happy path (user approval)**: After provider completes, user sees "Did you get the service?" card. User clicks "Approve Service". Photo modal appears. User captures 2 photos (tests multi-photo). Photos are uploaded. URLs recorded in orders/{orderId}.userApprovalPhotos. Order status transitions to "approved". Verifies AC-2, AC-3, AC-4, AC-5, AC-7.

- **Camera permission denied**: User clicks approve. Permission request pops up. User denies. Modal stays open with message "Camera required to approve. Please enable camera in settings." Retry button available. Verifies AC-6.

- **Network failure during upload**: User captures photo. Network is cut (or simulated via throttling). Upload fails. Modal shows "Uploading... (retrying)" state. Network restored. Upload completes automatically. Order approved. Verifies AC-8.

- **Modal close without photo**: User clicks approve. Modal opens. User tries to close modal (no close button visible). Modal stays open. User must either capture a photo or navigate back. Verifies AC-1, AC-2.

- **Photos locked after approval**: User completes approval with 2 photos. Photos appear in gallery view. User tries to delete one photo. No delete button. Photos are read-only. Verifies AC-3.

- **Admin dispute view**: Admin logs in. Views a disputed order. Both providerCompletionPhotos and userApprovalPhotos arrays are visible with thumbnail previews and metadata. Verifies AC-11.

## Rationale

Mandatory photo capture is the only approach that materially reduces fraud and disputes. Optional photos are ignored by bad actors. Delayed photos are not contemporaneous and are easily staged. The mandatory choice is justified by the platform's core problem: without objective evidence, disputes are noise. With it, the platform becomes trustworthy.

The live-camera-only approach (no gallery uploads) is critical for evidence integrity. Pre-taken photos can be staged, filtered, or reused from a different service. A photo taken in the moment cannot.

The full-screen modal with disallowed close is not ideal UX, but it is the only pattern that ensures photos are actually captured. Soft friction (warnings, notifications) has been shown in research to be ignored by users under time pressure. Hard friction (cannot proceed without photo) makes the choice atomic and unavoidable.

Storing photos in Firebase Storage (not directly in Firestore) is the right choice: Firestore would hit quota limits quickly. Storage is designed for large blobs and scales to millions of photos cheaply. Metadata in Firestore plus URLs pointing to Storage is the standard pattern.

The geolocation capture (optional, can be null) provides an extra verification layer: a photo taken from a different location than the service address is a red flag. But it is optional because not all users grant location permission, and the app must still work without it.

The 90-day retention for non-disputed orders is a business call: it balances storage cost (delete old photos) against the risk of late disputes. Disputes are expected to be filed within days, not months. If no dispute is filed, the photos are no longer evidence and can be safely deleted. Disputed orders keep photos indefinitely for the admin and the escalation process.

## Build plan

1. **Create Firebase Storage paths and security rules**, satisfies AC-5
   - Set up Storage bucket for orders: orders/{orderId}/provider/{uid}/*.jpg and orders/{orderId}/user/{uid}/*.jpg.
   - Write security rules: only the uid that captured the photo and admins can read. Only the user can write (during photo upload).
   - Test with dummy photos that they persist and are readable by the right roles.

2. **Install and configure react-use-webcam library**, satisfies AC-9, AC-10
   - Add react-use-webcam to apps/user/package.json.
   - Create a reusable PhotoCaptureModal component in apps/user/src/components/modals/photo-capture-modal.tsx.
   - Component should display a live video feed from device camera, capture button, retake button, and a photo gallery showing captured photos.
   - Style with emerald and green colors, rounded 3xl, match the app's aesthetic.
   - Test camera access on both mobile and web.

3. **Implement camera permission request and error handling**, satisfies AC-6
   - Add permission request flow in PhotoCaptureModal. On first use, call getUserMedia(). If denied, show modal explaining the requirement.
   - Retry button to re-prompt. Track denial count. On second denial, block with message "Enable camera in device settings."
   - Surface permission errors as human friendly toasts.

4. **Create photo metadata capture and preview UI**, satisfies AC-3, AC-4
   - In PhotoCaptureModal, attach timestamp, device source ("mobile" or "web" via user-agent), and attempt geolocation capture.
   - Build photo gallery preview: thumbnails of captured photos with delete button (only before submission).
   - Show sequence number in gallery.
   - Test metadata capture with console logs or a test view.

5. **Implement photo upload to Firebase Storage**, satisfies AC-5, AC-7
   - Create async function uploadPhotosToStorage(orderId, userId, isProvider, photos).
   - Upload each blob to orders/{orderId}/provider/{uid}/{timestamp}.jpg or orders/{orderId}/user/{uid}/{timestamp}.jpg.
   - Return array of { url, timestamp, deviceSource, location, sequenceNumber }.
   - Handle upload errors and retry (single attempt here. Queueing happens in step 6).
   - Test with dummy photos. Verify URLs appear in Storage console.

6. **Create photo upload retry queue with network resilience**, satisfies AC-8
   - Build a simple queue in IndexedDB (or localStorage if small) to store pending photo uploads.
   - On app startup, check queue. If items exist and network is online, resume uploads.
   - Wrap photo upload in retry logic: exponential backoff, max 3 retries before user intervention.
   - Show "Retrying..." state in modal or order page.
   - Test by simulating offline mode (Chrome DevTools Network tab set to offline), then going online.

7. **Modify booking-details.tsx (provider) to integrate photo modal at completion**, satisfies AC-1, AC-7
   - Find the "Mark as Completed" button (current code line ~825).
   - On button click, open PhotoCaptureModal instead of directly calling updateOrderStatus.
   - Modal component returns captured photos or null (if closed without photos).
   - Only call updateOrderStatus if photos are returned and non-empty.
   - Pass photos to the Cloud Function.

8. **Modify order-details.tsx (user) to integrate photo modal at approval**, satisfies AC-2, AC-7
   - Find the "Approve Service" button (current code line ~854).
   - On button click, open PhotoCaptureModal instead of directly calling the approval Cloud Function.
   - Pass photos to handleApprove function.
   - Only mark as approved if photos are returned and non-empty.

9. **Update Cloud Function updateOrderStatus to accept and validate photos**, satisfies AC-5, AC-7
   - Modify functions/src/index.ts updateOrderStatus function (~line 2620).
   - Accept new payload: providerCompletionPhotos?: Photo[] and userApprovalPhotos?: Photo[].
   - Validate photos are non-empty if status is "completed" or "approved".
   - If validation fails, return 422 error with message "Photos required for this operation."
   - Write photos array directly to Firestore doc: orders/{orderId}.providerCompletionPhotos or .userApprovalPhotos.
   - Do NOT change status if photos validation fails (preserves AC-7 atomicity).

10. **Build Firestore security rules for photo access**, satisfies AC-11
    - Update firestore.rules: allow read on photo arrays only if user is the capturing uid or admin.
    - Test with real Firestore emulator or integration tests.

11. **Add photo cleanup Cloud Function for 90-day retention**, satisfies AC-11
    - Create a new Cloud Function deleteOldPhotos (triggers daily via Cloud Scheduler).
    - Query orders where orderStatus == "approved" and approvedAt < (now - 90 days).
    - Delete photos from Firebase Storage and remove photo arrays from Firestore doc.
    - Log deleted photo counts for audit.

12. **Integrate geolocation API (optional, can fail gracefully)**, satisfies AC-4
    - In PhotoCaptureModal, on photo capture, attempt navigator.geolocation.getCurrentPosition().
    - If user denies or times out, set location to null (no error, optional).
    - Attach location to metadata.
    - Test on web and mobile (some browsers restrict location to HTTPS only).

13. **Build photo viewing gallery in dispute resolution (admin only)**, satisfies AC-11
    - Create a new component OrderPhotosGallery in apps/admin/src/components/order-photos-gallery.tsx.
    - Display both provider and user photo arrays, thumbnails, metadata, timestamps.
    - Allow admin to enlarge photos and view full metadata.
    - Accessible only to users with admin role.

14. **End-to-end testing on real devices**, satisfies all ACs
    - Test provider completion flow on real mobile and web.
    - Test user approval flow on real mobile and web.
    - Test camera permission prompts on iOS and Android.
    - Test offline scenario: capture photos, turn off network, attempt approve, reconnect, verify retry.
    - Test with multiple photos, deletions, re-captures.
    - Verify photos appear in Firestore and Storage.

## Consequences

**Positive**:
- Dramatically reduced dispute rates and fraud: objective visual proof is the best conflict prevention.
- Faster admin arbitration: no more "he said, she said." Photos are objective evidence.
- Increased platform trust: both users and providers see the system is fair and evidence-based.
- Stronger legal standing: timestamped photos with metadata are admissible in small claims or arbitration.

**Negative / tradeoffs**:
- Added friction for users: mandatory step in approval flow slows down the happy path slightly (5 10 seconds per approval).
- Accessibility concern: users without camera access (very old devices, corporate laptops with blocked cameras) cannot approve. Mitigation: clear error messaging and links to support.
- Storage cost: every service completion now creates 2+ photos. At 5 MB per photo, 1000 services/day = 10 GB/day = ~300 GB/month. Firebase Storage is ~0.02 per GB in the US, so ~6/month at this scale. Scales linearly. Budget ~0.01 per service for photo storage.
- Latency added to completion and approval: photo upload adds 2 5 seconds. For users on slow connections (3G, etc), can be 10 20 seconds. UX mitigated by clear progress indicator.

**Neutral**:
- New IndexedDB schema for upload queuing: minimal overhead, auto-deleted on successful upload.
- New Capacitor plugin for mobile app (if porting to Capacitor later): use Capacitor.Camera instead of react-use-webcam for native camera access. Current web-only implementation can be swapped.
- Firebase Storage cost needs monitoring: set up a budget alert in GCP Console for Storage to catch unexpected spikes.
- Scheduled Cloud Function for photo cleanup adds a small nightly job (minutes of compute time). Minimal cost.

## Follow-up

- [ ] Decide on geolocation accuracy vs privacy: if geolocation is rejected by users frequently, consider making it truly optional (not just null) and hiding it from the UI. Track rejection rate.
- [ ] Plan mobile app strategy: if easybuka plans a native iOS/Android app, use Capacitor Camera plugin instead of react-use-webcam for better camera access (native intent). Current web implementation is separate code path.
- [ ] Determine support process for users unable to access camera: should there be a manual review/override by admin? Document in support playbook.
- [ ] Monitor storage costs: after launch, set up GCP Cost Insights to track Storage spending. If exceeds budget, consider compression trade-offs.
- [ ] Audit photo retention: implement an admin dashboard to see how many orders have photos, how many are awaiting deletion, total storage size. Useful for cost planning.

## References

**Project sources**:
- AGENTS.md (React 19, Firebase 12, Tailwind CSS 4, shadcn/ui stack)
- apps/user/src/pages/bookings/booking-details.tsx (provider completion flow, current implementation lines 810 834)
- apps/user/src/page/order/order-details.tsx (user approval flow, current implementation lines 829 886)
- functions/src/index.ts (Cloud Function updateOrderStatus at line 2620, entry point for status changes)
- firestore.rules (existing security rules, will be extended for photo read access)
- storage.rules (existing Storage rules, will be extended for photo write/read by uid)

**Practices & standards**:
- Contemporaneous evidence: photos must be taken at the moment of action, not later. Prevents staging and fraud.
- Atomic transactions: photo upload succeeds or the entire status change fails. No partial states.
- User permissions pattern: explicit request, clear explanation, deny options, retry. Standard mobile/web permission UX.
- Geolocation as optional metadata: captured if available, used for verification, but not required. Graceful degradation.
- Firebase Storage + Firestore pattern: store large blobs in Storage, reference in Firestore with metadata. Industry standard for media apps.
