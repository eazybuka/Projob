# Cloud Functions (backend)

## Overview

All privileged/server logic for EazyBuka: provider and field-expert matching, Paystack payment
init/verify, order creation, FCM push fan-out, and scheduled timeout/reminder jobs. Runs on the
Firebase Admin SDK (bypasses security rules), so this is where anything trusted lives. Everything
is one file today.

## Key files

| File | Owns |
|---|---|
| `src/index.ts` | Every function (19 exports): matching, payments, orders, notifications, schedulers, reviews |
| `package.json` | Node 24 runtime; deps: firebase-admin, firebase-functions v2, axios, paystack-api, nodemailer |
| `.env` | Local function env (not committed values); secrets come from Firebase (`PAYSTACK_SECRET_KEY`, `STREAM_API_KEY`, `STREAM_API_SECRET`) |

Service flow: `createServiceRequest`, `notifyNearbyProviders`, `notifyUserOnAcceptance`,
`autoExpireRequests`, `notifyUserNoProviders`, `enforcePaymentTimeout`, `sendProviderServiceReminder`,
`initializePayment`, `verifyPayment`, `updateOrderStatus`, `autoApproveCompletedOrders`, `submitReview`.
Consultation flow: `notifyNearbyFieldExperts`, `notifyUserOnExpertAcceptance`,
`createConsultationRequest`, `getConsultationMatchStatus`, `notifyUserNoFieldExperts`,
`initializeConsultationPayment`, `verifyConsultationPayment`, `getStreamVideoToken` (mints a Stream
Video user token for the order owner; secrets `STREAM_API_KEY`/`STREAM_API_SECRET`; both apps join
call type `default`, id `consult-{requestId}`).

Verification: one `verification/{id}` document per application. `type: "identity_kyc"` (ID, address,
photo, phone; once per account), `type: "expert"` (one field of expertise; certificates, bio, video,
no identity documents) and service applications (no type; paused for launch). The admin app only
changes an application's `status`; `onVerificationReviewed` (`src/verification-review.ts`) applies the
outcome: KYC approval sets `users.kycStatus`/`verified` (the marketplace Verified-seller badge, kept on
listings by `syncSellerVerification`); expert approval merges the field into `field-experts/{uid}.expertise`
(only once KYC is approved, else it waits with `awaitingKyc` and goes live when the KYC lands); service
approval adds to `services/{uid}.verifiedServices`. Those fields are server-only in `firestore.rules`.
`extractDateFromDocument` (OCR) picks a document's expiry with `src/shared/document-dates.ts`
(month names, passport MRZ, expiry labels) and returns it as `expiryDate`.

## Commands

```bash
cd functions
npm install
npm run build          # tsc — must pass before deploy
npm run lint
npm run test:ledger    # payments tests on the Firestore emulator (port 8181)
npm run test:unit      # pure-function tests (shipping, contact, reviews, document dates, verification review)
npm run test:rules     # firestore.rules tests: who may read/write what (port 8282, run after any rules change)
npm run serve          # build + emulators (functions only)
npm run deploy         # firebase deploy --only functions
npm run logs
```

## Conventions

- **Functions v2 API** only (`onDocumentCreated`, `onDocumentUpdated`, `onSchedule`, `onCall`). Region `us-central1`; scheduler timezone `Africa/Lagos`.
- Log with `import * as logger from "firebase-functions/logger"` — `logger.error("❌ name error:", err)`. Every function is wrapped in try/catch; `onCall` throws `new Error(message)` on failure (surfaced to the client).
- **Secrets via `{ secrets: ["PAYSTACK_SECRET_KEY"] }`**, never hardcoded. Paystack currency NGN, amounts in kobo (`amount * 100`).
- camelCase field names; the `status`/`paymentStatus` vocabularies are fixed — see the status machines in `../context/architecture.md`.
- Firestore is set with `ignoreUndefinedProperties: true`; still avoid writing `undefined`.
- Matching reads all `role=='provider'` users then filters in code (verified, within `MAX_DISTANCE_KM`, exact serviceId→subcategoryId→subServiceId) — deliberately not filtered at the query level so missing fields don't silently exclude providers.

## Gotchas

- **`const DEMO_MODE = true`** compresses all payment/reminder timers for demos (warning after 2 min, expiry after 3 min, faster schedulers). **Must be `false` for production.**
- **Payment verification must stay idempotent** — reuse the stored `orderId` (`verifyPayment`) / `bookingId` (`verifyConsultationPayment`) on repeat calls.
- `resolveCallbackUrl()` validates the client-supplied origin against an allowlist (`localhost` always + `ALLOWED_ORIGINS`/`APP_URL`) to prevent open redirects. Set `APP_URL`/`ALLOWED_ORIGINS` in the deployed function env.
- Provider services treat `verified === true` as source of truth and intentionally ignore the stale `verifying` flag.
- Email-sending functions (`sendWelcomeEmail`, `sendPhoneVerifiedEmail`, `confirmPhoneVerificationCode`, `startEmailSignup`, `sendProviderVerifiedEmail`, `sendPasswordResetLink`, `notifyUserOnAcceptance`/`acceptServiceBooking`/`enforcePaymentTimeout` via `sendPendingPaymentEmail`/`sendPaymentReminderEmail`) all require `secrets: ["EMAIL_PASSWORD"]` bound in their options — without it `getEmailTransporter()` auths with an empty password and every send fails silently into `logger.error`. `sendMail` calls go through `sendMailWithRetry()` (transient-error backoff) and, on the two client-invoked callables (`sendPasswordResetLink`, `sendPhoneVerifiedEmail`), `checkEmailRateLimit()` (60s cooldown + daily cap per recipient and per client `fingerprintId`, backed by the `emailRateLimits` Firestore collection).
- **Event emails are queued:** `sendUserEmail(userId, …)` (`src/shared/email.ts`) only writes `mail_queue/{id}` (never throws, needs no secret), and `processMailQueue` (`src/mail-queue.ts`, `retry: true`) renders and sends it: temporary SMTP failures are retried by the platform up to `MAX_MAIL_ATTEMPTS`, permanent ones (or the cap) mark the mail `failed` and raise an `email_failed` admin alert, so check `mail_queue` where `status == "failed"`. `mail_queue` has no security rule, so clients can't read it. Provider-app links use `appOrigin("provider")` (`PROVIDER_APP_URL`, else the user app's origin). Promoter-programme messages live in `src/promoters/notifications.ts`; commission notices come from the `onPromoAttributionWritten` trigger, and `endExpiredPromoCampaigns` ends campaigns past `endsAt` (codes already stop working then).
- **Runtime options live in `src/options.ts`, which must stay `index.ts`'s first import.** firebase-functions v7 copies global options into a function when it is defined, so `setGlobalOptions` anywhere later silently misses every function in an imported module (they got 1 vCPU and no instance cap). Defaults: `gcf_gen1` (~0.17 vCPU, one request at a time), 10 instances, because the us-central1 Cloud Run CPU quota is 20 vCPU. `HOT_OPTIONS` (1 vCPU, 40 concurrent requests, 2 instances) is for the few bursty user-facing callables; add to it only after raising the quota.
- **Reference data is cached per instance** with `cached(key, ttlMs, load)` (`src/shared/cache.ts`: TTL, single-flight, serves the last good value if a reload fails): shipping zones/regions/settings 5 min, `platform_settings/promoters` 1 min, `config/payouts` 30 s. An admin's change can take that long to apply. Off against the Firestore emulator. Never cache balances, stock or anything a decision must read fresh.
- **Query-only index fields** (`src/shared/indexing.ts`, kept by the triggers in `src/index-maintenance.ts`): `field-experts.expertiseKeys` (expert matching, `array-contains-any`), `users.locationGeohash` (providers only; provider matching by geohash ranges, then exact distance), `products.searchTerms` (word-prefix product search; the user app's `src/lib/search/product-search.ts` mirrors the word rules). Matching falls back to the old full read when nothing is indexed yet or the indexed query fails. `runIndexBackfill` (admin, Treasury → "Rebuild Indexes") fills them on old documents. `refreshExpertDirectoryStats` rebuilds `public_stats/expertDirectory` hourly for the expert directory page. Promo clicks are queued in `promo_clicks` and added to the totals by `rollupPromoClicks` every 5 minutes, so click counts lag by up to 5 minutes.
- **Sign-up is email-code, not SMS.** `startEmailSignup` emails a 6-digit code (stores only a salted hash in `emailSignupCodes/{sha256(email)}`, 10 min TTL, 30s resend cooldown via `checkEmailRateLimit`) and `completeEmailSignup` checks it (max 5 tries), creates the Auth user with `emailVerified: true` and the profile docs via `createUserProfileDocs`, rolling the Auth user back if the docs fail. Google sign-in creates the profile through `createUserCollections`, which takes email/phone from the Auth token. Phones are verified only in provider KYC, with no Firebase phone auth: `sendPhoneVerificationCode` stores a hashed code in `phoneVerificationCodes/{uid}` and delivers it through Termii (`src/shared/termii.ts`: SMS on the DND route, WhatsApp, or a voice call; secrets `TERMII_API_KEY`, `TERMII_BASE_URL`, `TERMII_SENDER_ID`), and `confirmPhoneVerificationCode` checks it and sets `users.phoneNumber` + `phoneVerified`. There is no phone sign-in. `emailVerified`/`phoneVerified` are locked against client writes in `firestore.rules`, and a verified `phoneNumber` can't be changed from the client.
- **Public provider profiles:** `publicProfiles/{uid}` (public read, no client writes) is what the user app's `/providers/:id` page shows. `syncPublicProfile` (`src/public-profile.ts`, on every `users/{uid}` write, providers only) copies a whitelist: display name (store name, else first + last name), photo, `coverImage`, `publicBio` (contacts masked as `[contact hidden]`, max 500), `publicCity`/`publicState`, `verified`, `createdAt` as `memberSince`. It writes only when a public value changed and deletes the record when the user stops being a provider. Never add private fields (email, phone, `location`, KYC) to `publicProfileFrom`. `runIndexBackfill` (`only: "publicProfiles"`) builds it for existing providers.
- **Invite rewards and EazyBuka credit (spec 0009, `src/referrals.ts`).** Own codes live in `referral_codes/{EB-XXXXXX}` (made by `getMyReferralCode`); `users.referralCode` is the code a user *typed at sign-up*, not their own. `createUserProfileDocs` links the friend (`referrals/{friendUid}`), and `onProductOrderDeliveredReferral` credits both people when the friend's first qualifying order's escrow is released (never at sign-up; not for orders bought from the inviter; capped per inviter; milestone bonuses). Credit sits in `reward_credits/{uid}`, never in the cash wallet, so it can't be withdrawn; on the ledger it is `platform:customer_credit` (marketing expense → customer credit when awarded; customer credit → seller on delivery). `placeProductOrder({useCredit})` takes up to `maxCreditPercent` of a checkout off what the buyer pays (`product_orders.creditAmount`, not in `totalAmount`); unpaid card checkouts and refunds give it back. Everything is set in `platform_settings/referrals` (admin → Marketplace → Invites) and nothing pays until `enabled`; the user app also needs `VITE_FEATURE_REFERRALS=true` to show the tab.
- **Flash sales (spec 0009, `src/payments/flash-sales.ts`).** Sellers call `createFlashSale` (checked against `platform_settings/flash_sales`: minimum discount, duration, stock; one sale per product; products with options excluded). `flash_sales/{id}` holds the terms and the `sold` counter; `products.flashSale` is a copy for cards, written only by the backend, and `firestore.rules` locks the product's price while it is set. `placeProductOrder` prices a line with `saleUnitPrice` (sale price only while live, refuses more units than are left) and takes the units in its transaction, paid or not; `cancelUnpaidOrder` gives them back. `quoteShipping` uses the same price. `cancelFlashSale` (seller or admin) and `endFlashSales` (every 5 min) close sales and clear the product copy. `placeProductOrder` also takes `expectedTotal` and refuses to charge more than that.
- **Paid boosts (spec 0009, `src/payments/boosts.ts`).** `purchaseBoost({productId, days: 7|30})` takes the admin's price (`platform_settings/boosts`) plus 7.5% VAT from the seller's wallet (ledger: wallet → `platform:advertising_revenue` + `platform:vat_payable`), writes a receipt to `product_boosts`, and sets `products.boostedUntil` (rules lock it from clients). A boost bought while one runs starts when it ends; capped at `maxDaysAhead`. No in-app refunds: use a ledger adjustment. The user app puts up to `maxSponsoredPerPage` boosted products first (rotating hourly) and always labels them "Sponsored".
- **Team buying, "Team up" (spec 0009, `src/payments/team-buys.ts`).** `setTeamBuy` puts `products.teamBuy {price, size}` (rules lock it). `placeProductOrder({team: {mode: "start"} | {mode: "join", groupId}})` charges the team price for one product and creates/joins `group_buys/{id}` (public counts; `members/{uid}` backend-only). Member orders sit in `deliveryStatus: "awaiting_team"` (seller can't ship, buyer can't confirm or dispute, admin can't settle) until the last place is paid, then all move to `order_placed` (`releaseTeamOrders`; card payments do this in `fulfillMarketplacePayment`). The product page lists open teams (`group_buys` by `productId`, `status == forming`) so anyone can join one. An unpaid card member's place is released by `cancelUnpaidOrder`. `expireTeamBuys` (every 5 min) marks a late team `failing`, refunds paid members the way they paid (card members through Paystack via `src/payments/marketplace-card-refunds.ts`, the same steps as consultation card refunds, falling back to the wallet after `MAX_REFUND_ATTEMPTS`; wallet members to the wallet) with stock and credit back (`refundTeamOrder`, a wrapper over `refundUndeliveredOrder`), cancels unpaid ones, then marks it `failed`; it is safe to re-run. Settings in `platform_settings/team_buys`.
- **Order lifecycle (spec 0009, `src/payments/order-*.ts`).** Clients never write `product_orders.deliveryStatus` (rules); every step is a callable in `order-lifecycle.ts` that writes `history[]`, sets the next deadline and notifies. Deadlines (`acceptBy`, `shipBy`, `cancelRespondBy`, `autoCompleteAt`, plus one timer `reminderAt`/`reminderKind` for reminders and soft deadlines) are enforced by `advanceProductOrders` every 15 min, each order in its own re-checking transaction, so re-runs and admin extensions are safe. Every cancellation of a paid order goes through `refundUndeliveredOrder` (`order-refunds.ts`): card through Paystack (`marketplace-card-refunds.ts`), wallet to the wallet, stock/flash units/credit/coupon/attribution restored; after `maxFailedAttempts` failed deliveries the seller keeps the delivery fee (held 48h). Timings live in `platform_settings/orders` (cached 1 min). `seller_stats/{uid}` (public) is rebuilt daily by `refreshSellerStats`, which alerts admins (`seller_performance`) but never pauses a seller. After deploying, run `runOrderDeadlineBackfill` (admin → Marketplace → Stuck Orders & Timings) once so older open orders get deadlines counted from then.
- **Minimum checkout (spec 0009, `src/payments/checkout-minimum.ts`).** `placeProductOrder` refuses a cart whose items total (server prices, flash-sale prices included, before coupons, credit and delivery) is under `platform_settings/marketplace.minOrderAmount` (₦10,000 when unset, 0 = off, cached 1 min). Team orders are exempt. Emulator tests that buy cheap items set `minOrderAmount: 0` in their `before`.
- `sendPhoneVerificationCode` is gated by `enforcePhoneOtpRateLimit` (exponential cooldown 30s→600s + daily cap per phone number and per client `fingerprintId`, in `phoneOtpRateLimits`) plus a per-account daily cap. `checkPhoneOtpRateLimit` and `sendPhoneVerifiedEmail` remain only for app builds released before email sign-up.

## Related specs

- Spec 0003 (order tracking, live location, reviews): `../docs/specs/0003-order-tracking-reviews/`. `updateOrderStatus` now enforces the order state machine + a `service_started` due-time gate + a `disputed` client action; `autoApproveCompletedOrders` (scheduler) settles stale `completed` orders in a transaction; `submitReview` writes `reviews/{orderId}` and the running rating aggregates on `users` and `services-catalog`. Orders are backend-write-only (no client writes); new collections `liveLocations` (provider streams position) and `reviews` (backend-only writes).

Deep backend reference: `../context/architecture.md` (data model, status machines, per-function responsibilities).

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
