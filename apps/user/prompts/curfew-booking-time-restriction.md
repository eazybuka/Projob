# Prompt: 10 PM Booking Curfew (services + physical consultations)

## Goal
Stop users from booking work that runs late. Two flows, one rule family, enforced on the client
(for UX) **and** the server (so it can't be bypassed).

- **Service booking** (`book-service.tsx`): the provider must **finish by 10:00 PM**. So the latest
  allowed start = `22:00 − totalServiceDuration`. A 2h basket ⇒ latest start 20:00.
- **Physical consultation** (`book-consultation.tsx`): hard **10:00 PM start cutoff** (no duration in
  the model). `online` consultations are **unrestricted**.
- **No opening hour.** Only cap is 10 PM. For **same-day** bookings, also block times already in the
  past (wall clock).
- Curfew is a **wall-clock** rule at **22:00 Africa/Lagos (WAT)** — the app's only market. Comparing
  `"HH:mm" <= "22:00"` is timezone-agnostic; only the "is it in the past?" check needs a real clock,
  and the server uses Africa/Lagos for that.

`22:00` is **inclusive**: a service that ends exactly at 22:00, or a physical consultation that starts
at 22:00, is allowed. 22:01 is not.

---

## 1. Shared client util — `src/lib/curfew.ts` (NEW, named exports)

Single source of truth for the client. Keep it pure/testable.

```ts
export const CURFEW_END_MIN = 22 * 60; // 22:00 inclusive

// "2h 30min" | "2h" | "45min" -> minutes. Reuse the parsing already inline in
// book-service.tsx getTotalDuration (h + min), tolerant of missing pieces.
export function parseDurationToMinutes(duration: string): number

// Sum a cart/services array's durations.
export function totalDurationMinutes(items: { duration: string }[]): number

// "HH:mm" <-> minutes helpers
export function timeStrToMinutes(t: string): number      // "20:30" -> 1230
export function minutesToTimeStr(m: number): string       // 1230 -> "20:30"

// Latest start (minutes) so start+duration <= 22:00. Can be negative if the
// basket is longer than the whole day up to 22:00 — caller treats <0 as
// "cannot be booked today at all".
export function latestStartMinutes(durationMin: number): number // CURFEW_END_MIN - durationMin

// Current wall-clock minutes for a given date, or null if the date is not today.
// Uses the device clock (assumed WAT for this market).
export function nowMinutesIfSameDay(dateStr: string): number | null

// The one validator both pages call on submit.
// mode 'finish-by' = services (end must be <= 22:00)
// mode 'start-by'  = physical consultation (start must be <= 22:00)
export function validateBookingTime(args: {
  dateStr: string;              // "YYYY-MM-DD"
  timeStr: string;              // "HH:mm"
  durationMin?: number;         // required for 'finish-by'
  mode: 'finish-by' | 'start-by';
}): { ok: true } | { ok: false; reason: string }
```

Validation logic:
- If `timeStr` empty/malformed ⇒ `{ ok:false, reason:'Please pick a valid time.' }`.
- Same-day past-time: if `nowMinutesIfSameDay(dateStr)` is non-null and `start < now`
  ⇒ reason `"That time has already passed. Pick a later time."`.
- `finish-by`: `start + durationMin > CURFEW_END_MIN`
  ⇒ reason ``Bookings must finish by 10:00 PM. Latest start for these services is
    ${minutesToTimeStr(latest)}.`` (if `latest < 0`, reason: these services are too long to finish
    by 10 PM today — pick another day / fewer services).
- `start-by`: `start > CURFEW_END_MIN`
  ⇒ reason `"Physical consultations must start by 10:00 PM."`.

Follow code-standards: named exports, kebab-case filename, `@/` alias.

---

## 2. Service page — `src/page/services/book-service.tsx`

- Import from `@/lib/curfew`. Compute `durationMin = totalDurationMinutes(cartItems)` (memoize;
  reuse for the existing `getTotalDuration` display too, or leave that as-is).
- Compute `latestStart = latestStartMinutes(durationMin)`.
- On the **Preferred Time** `<input type="time">`:
  - Set `max={latestStart >= 0 ? minutesToTimeStr(latestStart) : '22:00'}`.
  - When the selected date is **today**, also set `min={minutesToTimeStr(nowMinutes)}` so the native
    spinner nudges users. (`max`/`min` on native time inputs are hints only — do not rely on them.)
- Add helper text under the field, e.g.
  `Latest start for these services is {minutesToTimeStr(latestStart)} so they finish by 10:00 PM.`
  If `latestStart < 0`, show a warning instead: the basket can't finish by 10 PM today.
- In `handleSubmitRequest`, **before** submitting, call
  `validateBookingTime({ dateStr: preferredDate, timeStr: preferredTime, durationMin, mode: 'finish-by' })`.
  On `!ok`, `toast.error(reason)` and return (match the existing validation style around line 200).
- **Creation now goes through a callable, not `addDoc`.** Replace the direct
  `addDoc(collection(db, 'serviceRequests'), serviceRequest)` with a `httpsCallable` to
  `createServiceRequest` (see §4b). Send the same `serviceRequest` payload **minus** the fields the
  server must own/stamp itself — do **not** send `userId`, `status`, `paymentStatus`, `createdAt`,
  `updatedAt`, `noProvidersNotificationSent` (the function stamps these). Keep sending `services`,
  `cartIds`, `userLocation`, `userAddress`, `userPhone`, contact/profile echo fields, `preferredDate`,
  `preferredTime`, `additionalNotes`, `promoCode`, plus `scheduledDurationMinutes: durationMin` and
  `scheduledEndTime: minutesToTimeStr(startMin + durationMin)` as convenience echoes (server still
  recomputes authoritatively — never trusts them).
- The callable returns `{ requestId }`; navigate to `/services/match-result/${requestId}` exactly as
  today. Import `functions` from `@/config/firebase` (already initialized there) rather than calling
  `getFunctions()` inline — matches the firebase-singleton rule. Wrap in try/catch and surface the
  server's thrown message via `toast.error` (the curfew message comes from the server on a bypass).

## 3. Consultation page — `src/page/field-expert/book-consultation.tsx`

- Import from `@/lib/curfew`. `date` is a `Date`; derive `dateStr` as local `YYYY-MM-DD`.
- Only enforce when `consultationType === 'physical'`:
  - Set `max="22:00"` on the time input when physical; clear the `max` for `online`.
  - When physical **and** the picked date is today, set `min` to now.
  - Helper text when physical: `Physical consultations must start by 10:00 PM.`
- In `handleProceedToPayment`, before calling `initializeConsultationPayment`, if physical call
  `validateBookingTime({ dateStr, timeStr: time, mode: 'start-by' })`; on `!ok`, `setError(reason)`
  and return. (Keep the existing `setError` pattern.)
- No client-side change needed for `online`.

---

## 4. Server enforcement

### 4a. Consultations — `functions/src/index.ts` → `initializeConsultationPayment`
Right after destructuring the callable payload / building `metadata` (it already has
`preferredDate`, `preferredTime`, `consultationType`):
- If `consultationType === 'physical'`:
  - Reject if `preferredTime` doesn't match `^\d{2}:\d{2}$` or `> "22:00"` ⇒
    `throw new Error("Physical consultations must start by 10:00 PM.")`.
  - Reject if the `preferredDate`+`preferredTime` is in the past (Africa/Lagos) ⇒
    `throw new Error("That time has already passed.")`.
- Reuse a small local `curfewCheck()` helper (below) so the logic isn't duplicated ad-hoc.
- This throws **before** any Paystack init, so no payment is created for an invalid booking.

### 4b. Services — NEW callable `createServiceRequest` in `functions/src/index.ts`
Move service-request creation off the client and behind an `onCall` (Functions v2, region
`us-central1`) so curfew (and ownership) is enforced authoritatively before the doc exists. The
existing `notifyNearbyProviders` onCreate trigger still fires on the Admin-SDK write, so matching is
unchanged.

The function:
- Auth: `if (!request.auth) throw new Error("You must be signed in.")`. **Stamp `userId` from
  `request.auth.uid`** — never trust a client-supplied userId.
- Validate the payload minimally: non-empty `services[]` (each with `serviceId`/`subcategoryId`/
  `subServiceId`), `preferredDate`, `preferredTime`, `userLocation` with numeric lat/lng, `userPhone`.
  Throw a human message on failure.
- **Curfew (authoritative):**
  - Recompute `durationMin` from `services[].duration` (mirror `parseDurationToMinutes` — add a
    server copy near `parseServiceDateTime`; do not trust the client's `scheduledDurationMinutes`).
  - `start = parseServiceDateTime(preferredDate, preferredTime)`; `end = start + durationMin`.
  - If `end` wall-clock in Africa/Lagos is **after 22:00**, throw
    `"Bookings must finish by 10:00 PM. Please pick an earlier time."`.
  - If `start` is in the past (Africa/Lagos) beyond a small grace (> 5 min), throw
    `"That time has already passed."`.
- On success, create the doc with the server stamping the trusted fields:
  `status: 'pending'`, `paymentStatus: 'unpaid'`, `noProvidersNotificationSent: false`,
  `createdAt`/`updatedAt: serverTimestamp()`, plus the recomputed `scheduledDurationMinutes` and
  `scheduledEndTime`. Persist the client's `services`, `cartIds`, location/contact echoes,
  `preferredDate`, `preferredTime`, `additionalNotes`, `promoCode`.
- Return `{ requestId: docRef.id }`.
- Wrap in try/catch per the functions convention; `logger.error("❌ createServiceRequest error:", e)`.

Shared curfew helper in `functions/src/index.ts` (near `parseServiceDateTime`):
```ts
const CURFEW_END_MIN = 22 * 60;
function toLagosMinutes(d: Date): number { /* hours*60+min in Africa/Lagos */ }
function isPastLagos(d: Date, graceMin = 5): boolean
```
Use `Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour12:false, hour:'2-digit',
minute:'2-digit' })` to read wall-clock minutes without a tz library. Reuse the same helper for the
consultation check in §4a.

Update `functions/AGENTS.md`: add `createServiceRequest` to the Service-flow function list.

### 4c. Firestore rules — `firestore.rules` (lock creation to backend)
Now that the callable (Admin SDK) owns creation, **remove client create** on
`serviceRequests/{userId}` — mirror the `orders` collection, which omits `create` precisely so only
the backend can create. Change line ~150–154 from allowing `create: if isSignedIn() && willBeOwner()`
to **no client create**; keep `read` (owner) and `update, delete` (owner) as they are so cancel/track
flows still work. Add a comment explaining creation is Cloud-Functions-only (curfew + ownership
enforced there), matching the `orders` note. No duration math in rules.

---

## 5. Tests (Vitest — matches existing `*.test.tsx` beside pages)
- `src/lib/curfew.test.ts`: `parseDurationToMinutes` ("2h", "45min", "2h 30min", junk),
  `latestStartMinutes`, `validateBookingTime` for both modes incl. the 22:00 boundary (inclusive),
  same-day past-time, and `latestStart < 0` basket.
- Extend `book-service.test.tsx`: submitting a start that overruns 22:00 is blocked client-side
  (toast, callable **not** invoked); a valid start invokes `createServiceRequest` and navigates to
  the returned `requestId`. Update existing mocks: the test currently mocks `addDoc` — switch to
  mocking the `httpsCallable`/`createServiceRequest` path.
- Add coverage in the consultation flow: physical after 22:00 blocked; the same time as `online`
  proceeds.

---

## 6. Out of scope (call out, don't build)
- Configurable/remote curfew hour (hard-coded 22:00 for now; note it could move to Remote Config).
- Provider-side app changes.
- Per-service-category curfews or opening hours.

## 7. Checks to run
- `npm run lint` and `npm run build` (root).
- `cd functions && npm run build && npm run lint`.
- Vitest for the new/updated specs.

## 8. Manual test steps
1. Services: add a ~3h basket, open Book Service, pick today — the time field caps at ~19:00 and the
   helper text says so; try to force a 21:00 start ⇒ blocked toast, no request created. Pick 18:00 ⇒
   request created with `scheduledEndTime: "21:00"`.
2. Services (server): call `createServiceRequest` directly (e.g. via the emulator or a console
   snippet) with a late time ⇒ the callable **throws** the curfew message and **no** `serviceRequests`
   doc is created (so no providers are notified). A valid time returns `{ requestId }` and the doc
   appears with server-stamped `status: 'pending'`. Confirm a direct client `addDoc` to
   `serviceRequests` is now **denied** by rules.
3. Consultation: physical + 22:30 ⇒ blocked in UI; if forced, callable throws before Paystack. Switch
   to online + 22:30 ⇒ allowed. Same-day past time ⇒ blocked.
