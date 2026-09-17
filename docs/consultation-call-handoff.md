# Consultation Calling Feature — Handoff

> Paste-ready context for a fresh Claude Code session working in this `easybuka/`
> monorepo. Self-contained: a new session in this folder won't have the prior
> conversation's memory.

## Where you are

A Turborepo monorepo holding two Vite + React 19 + Firebase apps for the EasyBuka
services marketplace, plus a shared Cloud Functions backend. Firebase project:
`eazybuka-v2`.

```
apps/provider   → provider / field-expert app (was a separate "client" repo)
apps/user       → customer app (was a separate "user" repo)
functions/      → ONE consolidated Cloud Functions package (all 28 functions),
                  deployed from repo root: `npx firebase deploy --only functions`
packages/shared → @easybuka/shared workspace package (compiled to dist/)
```

## Goal: continue building the in-app consultation calling feature

Calls use Stream Video (`@stream-io/video-react-sdk` on the client,
`@stream-io/node-sdk` in functions). Both apps join the SAME call. The call
contract lives in `packages/shared/src/stream.ts` as `CALL_TYPE` (`"default"`)
and `callIdFor(requestId)` = `` `consult-${requestId}` `` — both apps import it,
don't hardcode it.

### Key files
- Provider call page:  `apps/provider/src/pages/bookings/consultation-call.tsx`
- User call page:      `apps/user/src/page/field-expert/consultation-call.tsx`
- Provider launch:     `apps/provider/src/pages/bookings/consultation-details.tsx`
- User launch:         `apps/user/src/page/order/consultation details.tsx`
- Backend token fn:    `functions/src/index.ts` (`getStreamVideoToken`)

The token function is already fixed & deployed: it gates issuance to the order's
participants (`userId | expertId | providerId`) and mints everyone with Stream's
built-in `"user"` role. **DO NOT** use a custom `"expert"` role — it isn't
defined in the Stream dashboard and breaks the call.

## The 4 features to build

Most span BOTH apps + sometimes the backend — keep them in lockstep, and put
shared code in `packages/shared`.

1. **Notify-to-join** — when one party joins first, the other gets notified/rung
   to join. Not built yet. Prefer Stream's built-in "ringing call" over
   hand-rolled FCM if practical.
2. **Booked-date gating** — the call only works on `order.preferredDate`. Enforce
   on the client AND server-side in `getStreamVideoToken` (don't mint a token
   outside the window). Not built yet.
3. **Auto-end after allotted time**, tracked in real time (e.g. a 1-hour booking
   ends at 1 hour). Partially built — the current timer is anchored to Stream's
   `session.started_at`, which works for ONE continuous call.
4. **Leave & rejoin → only the REMAINING time is given back** (time already spent
   is deducted). NOT built, and it CONFLICTS with #3's current design:
   `session.started_at` resets when everyone leaves, so today a rejoin gives a
   fresh full hour. Needs a persisted consumed-time budget in Firestore that both
   apps read.

### OPEN DECISION for #4 (ask the user before implementing)
Do they mean:
- **(A) active talk-time only** — leaving pauses the clock, time away is free; or
- **(B) fixed deadline from first join** — the hour runs on the wall clock and
  leaving doesn't pause it.

(A) matches the user's wording but needs summing session durations (ideally
written by a Cloud Function since it's billing-adjacent). (B) is simpler.
Recommend one, then build.

## Suggested start
Read the two `consultation-call.tsx` files + `getStreamVideoToken`, confirm the
plan, ask the user the #4 A-vs-B question, then build. If a design decision is
load-bearing, run `/architect` first.

## Environment gotchas
- npm needs `legacy-peer-deps` (already set in root `.npmrc`). Install: `npm install`.
- Build everything: `npx turbo run build`. Functions build separately:
  `cd functions && npm install && npm run build`.
- Commits MUST be authored `eazybuka@gmail.com` (Vercel Hobby deploy rule).
- A repo hook "GateGuard" may block the first edit/command asking for "facts" —
  present the requested facts and retry, or disable with `ECC_GATEGUARD=off`.
- Remote: `github.com/eazybuka/Projob` (branch `main`). Keep it private.

## Outstanding (not part of the call feature, but open)
- Vercel repoint: two projects → repo `eazybuka/Projob`, Root Dirs `apps/provider`
  and `apps/user`. Until done, prod still deploys from the old repos.
- Rotate two secrets still in git history: the Firebase service-account key and
  the old Gmail app password. The email password was moved to an `EMAIL_PASSWORD`
  Cloud Functions secret; the old value must still be revoked.
