# Cloud Functions (backend)

## Overview

All privileged/server logic for EasyBuka: provider and field-expert matching, Paystack payment
init/verify, order creation, FCM push fan-out, and scheduled timeout/reminder jobs. Runs on the
Firebase Admin SDK (bypasses security rules), so this is where anything trusted lives. Everything
is one file today.

## Key files

| File | Owns |
|---|---|
| `src/index.ts` | Every function (17 exports): matching, payments, orders, notifications, schedulers |
| `package.json` | Node 24 runtime; deps: firebase-admin, firebase-functions v2, axios, paystack-api, nodemailer |
| `.env` | Local function env (not committed values); secrets come from Firebase (`PAYSTACK_SECRET_KEY`) |

Service flow: `createServiceRequest`, `notifyNearbyProviders`, `notifyUserOnAcceptance`,
`autoExpireRequests`, `notifyUserNoProviders`, `enforcePaymentTimeout`, `sendProviderServiceReminder`,
`initializePayment`, `verifyPayment`, `updateOrderStatus`.
Consultation flow: `notifyNearbyFieldExperts`, `notifyUserOnExpertAcceptance`,
`createConsultationRequest`, `getConsultationMatchStatus`, `notifyUserNoFieldExperts`,
`initializeConsultationPayment`, `verifyConsultationPayment`.

## Commands

```bash
cd functions
npm install
npm run build          # tsc — must pass before deploy
npm run lint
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

## Related specs

None yet. Deep backend reference: `../context/architecture.md` (data model, status machines, per-function responsibilities).

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
