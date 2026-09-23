# Prompt: Email send hardening — secret fix, retry, rate limit, fingerprint

## Goal

Three problems found while investigating "OTP says sent but never arrives":

1. **Phone OTP is unaffected by this prompt.** It's 100% client-side Firebase Phone Auth
   (`signInWithPhoneNumber` in `sign-up.tsx`) — no custom backend function sends it, so there is
   nothing here to retry/rate-limit/queue. "Sent successfully" just means Google's Identity
   Toolkit accepted the request, not that the SMS was delivered. Delivery failures are a Firebase
   Console config issue (Phone provider enabled, Blaze plan, Nigeria SMS region policy, test
   numbers, Authorized Domains for reCAPTCHA) — out of scope for code changes, confirmed with user.
2. **Email sending is silently broken in production.** `getEmailTransporter()`
   (`functions/src/index.ts:77-88`) reads `process.env.EMAIL_PASSWORD`, but none of the exported
   functions that (directly or transitively) call `sendMail` declare
   `secrets: ["EMAIL_PASSWORD"]`. In Functions v2, `process.env.X` is only populated for secrets
   explicitly bound that way — so Gmail auth fails every time, and every call site swallows the
   error into `logger.error` only.
3. **No retry, no rate limiting anywhere.** A transient Gmail hiccup fails permanently with no
   retry; nothing stops a user (or a script) hammering `sendPasswordResetLink` or
   `sendPhoneVerifiedEmail` repeatedly.

Decisions already confirmed with user (do not revisit):
- Keep Firebase Phone Auth as-is; this work only touches **email**.
- Use **open-source** `@fingerprintjs/fingerprintjs` (not Pro) as an extra rate-limit key. It's
  client-only with no server verification, so it stops casual resend-spam, not a determined
  scripted attacker — acceptable for v1.
- **No Cloud Tasks queue.** Gmail isn't billed per-send; the real cost/abuse control is the
  rate-limit gate blocking a send before it's attempted, plus in-process retry for transient
  failures. Do not introduce `google-auth-library`, `onTaskDispatched`, or any GCP IAM setup.

---

## 1. `functions/src/index.ts` — fix the secret binding

Add `secrets: ["EMAIL_PASSWORD"]` to the options object of every exported function that ends up
calling `sendMail` (directly or via `sendPendingPaymentEmail`/`sendPaymentReminderEmail`), matching
the existing `secrets: ["PAYSTACK_SECRET_KEY"]` convention used elsewhere in this file:

- `notifyUserOnAcceptance` (`onDocumentUpdated`, ~line 710-711) — calls `sendPendingPaymentEmail`
- `acceptServiceBooking` (`onCall`, ~line 813-814) — calls `sendPendingPaymentEmail`
- `enforcePaymentTimeout` (`onSchedule`, ~line 1061-1062) — calls `sendPaymentReminderEmail`
- `sendWelcomeEmail` (`onDocumentCreated`, ~line 4721-4725)
- `sendPhoneVerifiedEmail` (`onCall`, ~line 4862-4863)
- `sendProviderVerifiedEmail` (`onDocumentUpdated`, ~line 4949-4953)
- `sendPasswordResetLink` (`onCall`, ~line 5046-5047)

Example (`enforcePaymentTimeout`):
```ts
export const enforcePaymentTimeout = onSchedule(
    { schedule: TIMING.SCHEDULER_PAYMENT, region: "us-central1", timeZone: "Africa/Lagos", secrets: ["EMAIL_PASSWORD"] },
    async () => { ... }
);
```

---

## 2. `functions/src/index.ts` — retry-with-backoff wrapper

Add near `getEmailTransporter()` (after line 88):

```ts
const TRANSIENT_MAIL_ERROR_CODES = new Set(["ETIMEDOUT", "ECONNRESET", "ECONNREFUSED", "ESOCKET", "EAI_AGAIN"]);

function isTransientMailError(error: any): boolean {
    if (error?.code && TRANSIENT_MAIL_ERROR_CODES.has(error.code)) return true;
    // SMTP 4xx = temporary (throttling/greylisting) -> retry. 5xx = permanent -> don't.
    if (typeof error?.responseCode === "number") return error.responseCode >= 400 && error.responseCode < 500;
    return false;
}

// Retries only transient failures (network blips, SMTP 4xx). Permanent failures
// (bad auth, invalid recipient) fail fast — retrying those just delays the same
// error and risks the Gmail account being flagged for repeated bad auth attempts.
async function sendMailWithRetry(mailOptions: Parameters<ReturnType<typeof nodemailer.createTransport>["sendMail"]>[0]): Promise<void> {
    const backoffMs = [1000, 3000, 9000];
    for (let attempt = 0; ; attempt++) {
        try {
            await getEmailTransporter().sendMail(mailOptions);
            return;
        } catch (error: any) {
            if (attempt >= backoffMs.length || !isTransientMailError(error)) throw error;
            logger.log(`✉️ sendMail transient failure (attempt ${attempt + 1}/${backoffMs.length + 1}), retrying in ${backoffMs[attempt]}ms:`, error.message);
            await new Promise((resolve) => setTimeout(resolve, backoffMs[attempt]));
        }
    }
}
```

Replace every direct `transporter.sendMail(mailOptions)` / `getEmailTransporter().sendMail({...})`
call with `sendMailWithRetry(...)` (same argument), at these 6 sites:
- `sendPendingPaymentEmail` — line 153
- `sendPaymentReminderEmail` — line 210
- `sendWelcomeEmail` — line 4843
- `sendPhoneVerifiedEmail` — line 4933
- `sendProviderVerifiedEmail` — line 5026
- `sendPasswordResetLink` — line 5122

Each of these already wraps its `sendMail` call in try/catch — keep the existing catch/log/response
behavior, just swap the call itself. Note `sendPasswordResetLink`'s catch already rethrows an
`HttpsError("internal", ...)` on failure — that's fine, `sendMailWithRetry` still throws through to it
after exhausting retries.

---

## 3. `functions/src/index.ts` — rate limiting keyed by recipient + fingerprint

Add near the retry helper:

```ts
const EMAIL_RATE_LIMIT_COOLDOWN_MS = 60 * 1000; // matches the client's existing 60s OTP resend cooldown
const EMAIL_RATE_LIMIT_FINGERPRINT_DAILY_CAP = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

// Throws HttpsError('resource-exhausted', ...) if the recipient (and, if given,
// the device fingerprint) has sent this email type too recently or too often
// today. Two independent counters so a device spamming many different emails
// is caught even though each individual recipient is under their own cap.
async function checkEmailRateLimit(
    type: string,
    recipientKey: string,
    recipientDailyCap: number,
    fingerprintId?: string
): Promise<void> {
    const now = Date.now();

    const checkAndBump = async (docId: string, dailyCap: number) => {
        const ref = firestore.collection("emailRateLimits").doc(docId);
        await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const data = snap.data();

            if (data?.lastSentAt && now - data.lastSentAt < EMAIL_RATE_LIMIT_COOLDOWN_MS) {
                throw new HttpsError("resource-exhausted", "Please wait a moment before requesting this again.");
            }

            const windowStillOpen = !!data?.windowStart && now - data.windowStart < DAY_MS;
            const count = windowStillOpen ? data!.count : 0;
            if (count >= dailyCap) {
                throw new HttpsError("resource-exhausted", "Too many requests. Please try again later.");
            }

            tx.set(ref, {
                lastSentAt: now,
                windowStart: windowStillOpen ? data!.windowStart : now,
                count: count + 1,
            });
        });
    };

    await checkAndBump(`${type}_${recipientKey}`, recipientDailyCap);
    if (fingerprintId) {
        await checkAndBump(`${type}_fp_${fingerprintId}`, EMAIL_RATE_LIMIT_FINGERPRINT_DAILY_CAP);
    }
}
```

Apply in the two client-invoked callables, **before** any expensive work (link generation, HTML
build):

**`sendPasswordResetLink`** (unauthenticated, most abuse-prone — add `fingerprintId?: string` to
`SendPasswordResetLinkData`):
```ts
await checkEmailRateLimit("passwordReset", email.trim().toLowerCase(), 5, request.data.fingerprintId);
```
Call this right after the existing email-format validation, before `generatePasswordResetLink`.

**`sendPhoneVerifiedEmail`** (authenticated — add `fingerprintId?: string` to
`SendPhoneVerifiedEmailData`, key by `uid` since it's authenticated):
```ts
await checkEmailRateLimit("phoneVerified", userId, 5, request.data.fingerprintId);
```
Call right after loading `userDoc`/`userData`, before building the email body.

Do not add rate limiting to `sendWelcomeEmail`/`sendProviderVerifiedEmail` (Firestore triggers, not
directly client-invokable) or `sendPendingPaymentEmail`/`sendPaymentReminderEmail` (internal
helpers called from backend business logic, not exposed to repeated client calls).

`HttpsError` thrown inside `runTransaction`'s updateFunction rejects the transaction promise
immediately (it is not retried — Firestore only auto-retries on contention/ABORTED, not on errors
your own code throws), so it propagates straight out of `checkEmailRateLimit` to the caller.

---

## 4. `apps/user` — FingerprintJS client util

Install: `npm install @fingerprintjs/fingerprintjs` (run in `apps/user/`).

New file `apps/user/src/lib/fingerprint.ts` (named export, matches `lib/` convention):
```ts
import FingerprintJS from "@fingerprintjs/fingerprintjs";

let visitorIdPromise: Promise<string> | null = null;

// Loads once per app session and caches the result — FingerprintJS's own load()
// is already memoized internally, but we also cache the resolved visitorId so
// callers don't re-await the whole agent on every OTP/email action.
export function getVisitorId(): Promise<string> {
    if (!visitorIdPromise) {
        visitorIdPromise = FingerprintJS.load()
            .then((fp) => fp.get())
            .then((result) => result.visitorId)
            .catch(() => ""); // fingerprint is a best-effort signal — never block the actual request on it
    }
    return visitorIdPromise;
}
```

---

## 5. `apps/user/src/page/auth/forgot-password.tsx` — wire fingerprint in

Update the callable type and call (lines 47-51):
```ts
import { getVisitorId } from "@/lib/fingerprint";
// ...
const fingerprintId = await getVisitorId();
const sendReset = httpsCallable<{ email: string; fingerprintId?: string }, { success: boolean }>(
    functions,
    "sendPasswordResetLink"
);
await sendReset({ email: values.email, fingerprintId });
```

Handle the new rate-limit error case in the existing catch block (currently only checks
`invalid-argument`): add a branch for `resource-exhausted` that surfaces the server's message
directly via `toast.error(e.message)` (Functions `HttpsError` messages arrive in `e.message` on the
client SDK) instead of falling into the generic "Failed to send reset link" toast.

`sendPhoneVerifiedEmail` has no current caller in either app (`apps/user` or `apps/provider`) — leave
it uncalled; the secret fix and rate limit still apply defensively since it's a deployed public
`onCall` endpoint, but no client wiring is needed for it in this pass.

`apps/provider`'s forgot-password page uses the Firebase Auth SDK's own `sendPasswordResetEmail`
directly (not this custom callable) and already has its own `auth/too-many-requests` handling — no
changes needed there.

---

## 6. `functions/AGENTS.md` — doc note

Add a line under "Gotchas" noting: email-sending functions require `EMAIL_PASSWORD` secret bound
(now fixed) and are rate-limited via the `emailRateLimits` Firestore collection
(cooldown + daily cap per recipient and per client fingerprint).

---

## 7. Checks to run

- `cd functions && npm run build && npm run lint` (must pass — this repo has no functions test
  suite today, matching existing convention; verification here is build/lint + manual/emulator
  checks like every other function in this file).
- `npm run build` and `npm run lint` at repo root for `apps/user`.
- No new Vitest spec required — `getVisitorId()` is a thin, best-effort wrapper with no branching
  logic worth unit-testing in isolation; the meaningful behavior (rate limiting) lives server-side
  and isn't currently under test for any other function in this file either.

## 8. Manual test steps

1. Deploy functions, confirm `EMAIL_PASSWORD` secret is set (`firebase functions:secrets:access
   EMAIL_PASSWORD`) — trigger a password reset and confirm the email actually arrives now (previously
   silent no-op).
2. Request a password reset twice within 60 seconds for the same email → second request shows the
   "Please wait a moment" toast, no second email sent.
3. Request password resets for 6 different emails from the same browser within a day → the 6th is
   blocked by the fingerprint daily cap even though each individual email is under its own cap of 5.
4. Temporarily point `EMAIL_PASSWORD` at a wrong value to simulate a permanent auth failure — confirm
   the function fails fast (no multi-second retry delay) and logs once, not 3 times.
