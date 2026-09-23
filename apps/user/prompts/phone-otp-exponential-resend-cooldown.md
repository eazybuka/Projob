# Prompt: Server-side exponential rate limit for phone OTP requests

## Goal

Phone OTP send/resend (`signInWithPhoneNumber`, called from `sign-up.tsx` and `sign-in.tsx`, UI in
`OtpVerificationScreen.tsx`) has no rate limiting anywhere today, and the one guard that exists —
the client's 60s resend cooldown — doesn't actually hold: `handleResendClick` resets the cooldown
to a fresh value regardless of whether the resend succeeded, because the parent handlers
(`handleResendOtp` / `handleSendPhoneOtp`) catch their own errors internally and never rethrow. So
nothing currently stops a user (or script driving our page) from spamming OTP requests.

**Important architectural constraint:** unlike email (`sendPasswordResetLink` is *our* Cloud
Function — the only path an email can go out through), `signInWithPhoneNumber` talks directly from
the client SDK to Firebase's Identity Platform REST API. There is no Cloud Function of ours in that
path today, and the Firebase Web API key is not secret — a sufficiently sophisticated attacker can
always call Identity Platform directly, bypassing our UI and any check we add. Firebase's own
`RecaptchaVerifier` + per-number/per-project SMS quota is the backstop for *that* specific bypass
and is out of our control.

What we *can* and should do: make our own site's OTP request path go through a Cloud Function gate
first, so the enforcement isn't sitting in client React state (which is trivially edited via
devtools). This closes the realistic attack surface — someone hammering our actual UI/page — with
real server-side state in Firestore.

## 1. `functions/src/index.ts` — new rate-limit gate, called before every phone OTP send

Add near `checkContactAvailability` (same file, reuses the `DAY_MS` constant already defined
alongside `checkEmailRateLimit`):

```ts
const PHONE_OTP_COOLDOWN_SCHEDULE_SEC = [30, 60, 120, 240, 600]; // stays at 600s once exhausted
const PHONE_OTP_DAILY_CAP = 8;
const PHONE_OTP_FINGERPRINT_DAILY_CAP = 15;

// Exponential per-number cooldown (escalates with attemptCount within a rolling
// 24h window) plus a daily cap, mirroring checkEmailRateLimit's shape but with
// an escalating wait instead of a flat one. Also keyed by device fingerprint so
// one browser cycling through numbers is caught even though each number is
// under its own cap.
async function enforcePhoneOtpRateLimit(phoneNumber: string, fingerprintId?: string): Promise<void> {
    const now = Date.now();

    const checkAndBump = async (docId: string, dailyCap: number) => {
        const ref = firestore.collection("phoneOtpRateLimits").doc(docId);
        await firestore.runTransaction(async (tx) => {
            const snap = await tx.get(ref);
            const data = snap.data();

            const windowStillOpen = !!data?.windowStart && now - data.windowStart < DAY_MS;
            const attemptCount = windowStillOpen ? (data?.attemptCount ?? 0) : 0;

            const requiredWaitMs =
                PHONE_OTP_COOLDOWN_SCHEDULE_SEC[Math.min(attemptCount, PHONE_OTP_COOLDOWN_SCHEDULE_SEC.length - 1)] * 1000;

            if (data?.lastSentAt && now - data.lastSentAt < requiredWaitMs) {
                const waitSeconds = Math.ceil((requiredWaitMs - (now - data.lastSentAt)) / 1000);
                throw new HttpsError(
                    "resource-exhausted",
                    `Please wait ${waitSeconds}s before requesting another code.`,
                    { waitSeconds }
                );
            }

            if (attemptCount >= dailyCap) {
                throw new HttpsError("resource-exhausted", "Too many verification code requests today. Please try again tomorrow.");
            }

            tx.set(ref, {
                lastSentAt: now,
                windowStart: windowStillOpen ? data!.windowStart : now,
                attemptCount: attemptCount + 1,
            });
        });
    };

    await checkAndBump(`phone_${phoneNumber}`, PHONE_OTP_DAILY_CAP);
    if (fingerprintId) {
        await checkAndBump(`phone_fp_${fingerprintId}`, PHONE_OTP_FINGERPRINT_DAILY_CAP);
    }
}

interface CheckPhoneOtpRateLimitData {
    phoneNumber: string;
    fingerprintId?: string;
}
export const checkPhoneOtpRateLimit = onCall<CheckPhoneOtpRateLimitData>(
    { region: "us-central1" },
    async (request) => {
        const { phoneNumber, fingerprintId } = request.data;
        if (!phoneNumber || typeof phoneNumber !== "string") {
            throw new HttpsError("invalid-argument", "A valid phone number is required.");
        }
        await enforcePhoneOtpRateLimit(phoneNumber.trim(), fingerprintId);
        return { success: true };
    }
);
```

`HttpsError`'s third argument (`details`) round-trips to the client as `error.details`, so the
client can read the exact remaining wait rather than guessing.

## 2. `apps/user/src/page/auth/sign-up.tsx` — gate both the initial send and resend

Import `getVisitorId` from `@/lib/fingerprint`. In `onSubmitDetails`, right after the
`checkContactAvailability` call and before `signInWithPhoneNumber` (~line 211-214):

```ts
const fingerprintId = await getVisitorId();
const checkPhoneRateLimit = httpsCallable<{ phoneNumber: string; fingerprintId?: string }, { success: boolean }>(
    functions,
    "checkPhoneOtpRateLimit"
);
await checkPhoneRateLimit({ phoneNumber, fingerprintId });

setLoadingMessage("Sending 6-digit SMS verification code...");
const verifier = setupRecaptcha();
const confirmation = await signInWithPhoneNumber(auth, phoneNumber, verifier);
```

In the catch block (~line 220-228), add a branch before the generic fallback:

```ts
} else if (e.code === "functions/resource-exhausted") {
    toast.error(e.message || "Too many requests. Please try again later.");
}
```

Apply the identical check in `handleResendOtp` (~line 274-290), before `signInWithPhoneNumber`, and
**rethrow on failure** instead of swallowing it (needed for step 3 below):

```ts
const handleResendOtp = async () => {
    if (!formData?.phone_number) return;
    setLoading(true);
    setLoadingMessage("Sending fresh verification code...");
    try {
        const fingerprintId = await getVisitorId();
        const checkPhoneRateLimit = httpsCallable<{ phoneNumber: string; fingerprintId?: string }, { success: boolean }>(
            functions,
            "checkPhoneOtpRateLimit"
        );
        await checkPhoneRateLimit({ phoneNumber: formData.phone_number, fingerprintId });

        const verifier = setupRecaptcha();
        const confirmation = await signInWithPhoneNumber(auth, formData.phone_number, verifier);
        setConfirmationResult(confirmation);
        toast.success("New 6-digit code sent!");
    } catch (e: any) {
        console.error("Error resending OTP:", e);
        if (e.code === "functions/resource-exhausted") {
            toast.error(e.message || "Too many requests. Please try again later.");
        } else {
            toast.error("Could not resend code. Please try again later.");
        }
        throw e; // let OtpVerificationScreen know the resend did not succeed
    } finally {
        setLoading(false);
        setLoadingMessage("");
    }
};
```

## 3. `apps/user/src/page/auth/sign-in.tsx` — same gate on `handleSendPhoneOtp`

This one function handles both the initial send and resend (`onResend={handleSendPhoneOtp}`). Add
the same `checkPhoneOtpRateLimit` call before `signInWithPhoneNumber` (~line 287-288), the same
`resource-exhausted` branch in the catch (~line 292-300), and rethrow on failure so
`OtpVerificationScreen` doesn't treat a blocked request as a successful resend:

```ts
} catch (e: any) {
    console.error("Error sending OTP:", e);
    if (e.code === "auth/invalid-phone-number") {
        toast.error("Invalid phone number format.");
    } else if (e.code === "auth/too-many-requests") {
        toast.error("Too many requests. Please try again in a few minutes.");
    } else if (e.code === "functions/resource-exhausted") {
        toast.error(e.message || "Too many requests. Please try again later.");
    } else {
        toast.error(e.message || "Failed to send verification SMS.");
    }
    throw e;
} finally {
    ...
}
```

## 4. `apps/user/src/components/auth/OtpVerificationScreen.tsx` — local cooldown mirrors the server schedule, only advances on success

Keep a lightweight client-side cooldown as an optimistic UX layer (avoids a network round trip just
to disable the button, and gives instant feedback) — but it must not silently reset on failure. Use
the same schedule as the server so the two stay visually consistent:

```tsx
const RESEND_COOLDOWNS_SEC = [30, 60, 120, 240, 600];

const [resendStep, setResendStep] = useState(0);
const [cooldown, setCooldown] = useState<number>(RESEND_COOLDOWNS_SEC[0]);
```

```tsx
const handleResendClick = async () => {
    if (cooldown > 0 || resending) return;
    try {
        setResending(true);
        await onResend();
        // Only advance/reset on confirmed success — onResend now rethrows on failure.
        const nextStep = Math.min(resendStep + 1, RESEND_COOLDOWNS_SEC.length - 1);
        setResendStep(nextStep);
        setCooldown(RESEND_COOLDOWNS_SEC[nextStep]);
        setDigits(["", "", "", "", "", ""]);
        inputRefs.current[0]?.focus();
    } catch {
        // onResend already surfaced a toast with the server's exact wait time.
        // Re-arm a short guard cooldown so the button isn't immediately clickable
        // again (exact value isn't available here without prop-drilling error
        // details; the next real attempt gets the authoritative wait from the
        // server's resource-exhausted error either way).
        setCooldown(RESEND_COOLDOWNS_SEC[Math.min(resendStep + 1, RESEND_COOLDOWNS_SEC.length - 1)]);
    } finally {
        setResending(false);
    }
};
```

No changes needed to the countdown `useEffect` or button label — both already key off `cooldown`.

## 5. `functions/AGENTS.md` — Gotchas note

Add a line: phone OTP send/resend (`sign-up.tsx`, `sign-in.tsx`) is gated by
`checkPhoneOtpRateLimit` — exponential cooldown (30s→600s) + daily cap per phone number and per
client `fingerprintId`, backed by the `phoneOtpRateLimits` Firestore collection. This only protects
our own UI's request path; `signInWithPhoneNumber` itself talks directly to Firebase Identity
Platform and isn't something our backend can intercept — Firebase's own `RecaptchaVerifier`/quota
remains the backstop against a client bypassing our page entirely.

## 6. Checks

- `cd functions && npm run build && npm run lint`.
- `npm run build` and `npm run lint` at repo root for `apps/user`.
- Manual: sign-up phone step, click Resend repeatedly — cooldown grows 30s → 60s → 120s → 240s →
  600s; the `resource-exhausted` toast shows once the client-side guard is bypassed (e.g. by
  reloading the page to reset client state) and the server rejects instead.
- Manual: confirm a completely fresh phone number after a long-blocked one still sends on the first
  try (per-number counter isolation).
- Manual: same fingerprint (same browser), 16 different numbers in a day → the 16th is blocked by
  the fingerprint daily cap.