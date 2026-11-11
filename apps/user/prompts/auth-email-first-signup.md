# Auth rework: email-code sign-up, phone moves to KYC

## Why

Sign-up today is 5 steps and gated on SMS:
details form (8 fields incl. phone, gender, confirm-password) → SMS OTP (reCAPTCHA + rate-limit
callable + availability callable, unreliable SMS delivery in NG) → link email/password → profile
photo → **blocking** location + notification permissions.

Google sign-up is worse: it signs the user in, **deletes the Google account**, then makes them
type a phone number and a password anyway. Google sign-in for a new email just says "sign up first".

## What leading apps do (Airbnb, Uber, Slack, Notion, Linear, Stripe)

- **Social first, one tap.** Google creates the account immediately; Google already verified the email.
- **Minimum fields.** Name, email, password. No confirm-password (show/hide toggle instead), no
  gender, referral code hidden behind a link or taken from `?ref=`.
- **6-digit email code, not a link.** It works on the same phone, pastes and autofills, and submits by itself at 6 digits.
- **Feels instant.** The code screen opens the moment you press Continue, while the email sends in the background.
- **Ask for verification only when it's needed.** Phone and ID are checked when you become a seller or host (KYC), not at sign-up.
- **Ask for permissions in context.** Ask for location when you book, and notifications after the first booking. Don't make them a wall at sign-up.
- **Password managers work.** `autocomplete="email" / "new-password" / "current-password"`.

## New flows

### Sign-up (user app + provider app, same shape)
1. **Screen 1:** `Continue with Google` button, then the form: First name, Last name, Email, Password
   (strength meter, show/hide). The "Have a referral code?" link opens an optional field, which is pre-filled from `?ref=`.
2. **Screen 2:** "Check your email". The 6-digit code goes to the address, which can be edited. Resend after 30s, then 60s, then 120s.
   Auto-submits at 6 digits.
3. On success the server creates the account and the client signs in, then goes to `from` / dashboard.
   The photo step and the permissions wall are removed from sign-up (see the open decision below).

**Google:** one tap. If there is no `users/{uid}` doc, create the profile right away (no phone, no password)
and continue. This works the same from **both** the sign-in and sign-up pages. `GoogleOnboardingScreen` is deleted.

### Sign-in
- Email + password stays the main method, with Google next to it.
- **Phone + SMS code stays as a secondary option** ("Use phone number instead"). It works for
  every existing account (all of them have a verified phone today) and for providers/experts who verify
  a phone during KYC. Guard: if `getAdditionalUserInfo(result).isNewUser`, delete that
  auth user, sign out, and say "No account uses this number. Sign in with email or create an
  account." Today the guard is missing and an orphan auth user is left behind.

### Phone verification moves into provider KYC
A shared `PhoneVerificationCard` (provider app) is added to all three KYC screens:
`pages/dashboard/verify.tsx` (identity KYC), `pages/service-provider/upload-work-proof.tsx`,
`pages/field-expert/add-details.tsx`.
- Already verified (legacy accounts with `auth.currentUser.phoneNumber`) → it shows ✓ and the number.
- Otherwise: phone input → `checkPhoneOtpRateLimit` → `linkWithPhoneNumber(user, phone, invisibleRecaptcha)`
  → `OtpVerificationScreen` → `confirm(code)` → the new callable `markPhoneVerified`.
- `auth/credential-already-in-use` shows "This number is already linked to another account."
- The KYC **submit button stays disabled until the phone is verified**. The `verification` doc stores the verified number.

## Backend (functions/src)

- **Refactor:** move the `createUserCollections` batch into `createUserProfileDocs(uid, data)`.
  `phoneNumber` becomes optional (null). New fields: `emailVerified`, `phoneVerified: false`.
  `role` is limited to `"client" | "provider"`.
- **`startEmailSignup({ email, fingerprintId })`**, unauthenticated:
  validate and lowercase the email, then check if it's taken (`getUserByEmail`). If it is, return `already-exists` (same UX as today).
  Rate-limit with the existing `checkEmailRateLimit("signupCode", …)` (30s cooldown, daily cap, also per IP/fingerprint).
  Generate `crypto.randomInt(0, 1e6)` padded to 6 digits and store **only a salted SHA-256 hash** in
  `emailSignupCodes/{sha256(email)}` `{ hash, salt, expiresAt: +10min, attempts: 0 }`. Send a branded
  email through `buildBaseEmail` + `sendMailWithRetry` (`secrets: ["EMAIL_PASSWORD"]`).
- **`completeEmailSignup({ email, code, firstName, lastName, password, referralCode, role })`**:
  run a transaction that checks expiry and allows at most 5 attempts, using a constant-time hash compare, then delete the code doc.
  `admin.auth().createUser({ email, password, displayName, emailVerified: true })`, then
  `createUserProfileDocs`. If creating the docs fails, delete the auth user so the email isn't stuck.
  The client then calls `signInWithEmailAndPassword`. The existing `sendWelcomeEmail` trigger fires on the users doc.
- **`markPhoneVerified()`**, authenticated: reads the phone from the **Admin auth record** (it's trusted,
  never taken from the client), writes `users/{uid}.phoneNumber`, `phoneVerified: true`, `phoneVerifiedAt`, and
  sends the existing phone-verified email (`sendPhoneVerifiedEmail` logic is folded in; the old callable is kept for one
  release and then removed).
- **Speed:** turn on `pool: true` for the SMTP transporter. The client opens the code screen optimistically.
  Optional: `minInstances: 1` on `startEmailSignup` removes the cold start (about $5/mo).
- `firestore.rules`: confirm `emailSignupCodes` gets no client access (default deny). Add a rules test.

## Client cleanups

- `OtpVerificationScreen` (both apps): props `channel: "email" | "sms"` and `destination`. The copy and icon depend on the channel.
  Resend cooldown for email is 30s, then 60s, then 120s.
- Remove from sign-up: `RecaptchaVerifier`, `checkContactAvailability`, `linkWithCredential`, gender, confirm-password,
  the profile-photo step, `GoogleOnboardingScreen`. (The photo can be added in Settings.)
- `auth-context` / `public-route` comments: "signup in progress" now means Google profile creation only.
- `checkContactAvailability` stays deployed (the old provider builds still call it) until both apps ship.

## Out of scope

Forgot-password (already works), admin app, passkeys, magic links, changing a verified phone number.

## Open decision

**Permissions wall:** sign-in currently blocks entry until location and notifications are granted.
Recommended: remove the wall from sign-in and sign-up. Ask for location when the user books or searches nearby
(the booking pages already call `getAccuratePosition`), and ask for notifications with a soft prompt card on the dashboard.

## Checks

- `apps/user`: `npm run build`, `npm run lint`, existing vitest.
- `apps/provider`: `npm run build`, `npm run lint`.
- `functions`: `npm run build`, `npm run lint`, `npm run test:rules`.
- Manual: new email sign-up (wrong code ×5, expired, resend), Google new and returning, phone sign-in
  with an unknown number (no orphan user), provider KYC phone verify, number already in use.
