# EazyBuka pre-launch test plan

**Started:** 2026-11-13 · **Branch at audit:** `feat/provider-public-profile` (86efb53)
**Goal:** prove, with evidence, that EazyBuka is safe to open to real users and real money, and end with a GO / CONDITIONAL GO / NO-GO call.

> Rule for this document: a test is only ticked `PASS` when there is execution evidence (test output, screenshot, Firestore record, log line). "The code looks right" is `UNTESTED`, not `PASS`.

Status values: `TODO` · `PASS` · `FAIL` (link a bug) · `BLOCKED` (say why) · `N/A`
How values: `AUTO` (existing automated test) · `AUTO+` (automated test we must add) · `E2E` (browser automation) · `MANUAL` (a person on a real device) · `EMU` (Firebase emulator)

---

## 0. How we work through this

1. **Phase 0, set up the test environment.** Nothing financial gets tested until this is done (see §2).
2. **Phase 1, baseline.** Run every existing build, lint and test suite and record the result (§3).
3. **Phase 2, money.** Payments, ledger, wallets, withdrawals and payouts (§4.1 to §4.3). Highest priority.
4. **Phase 3, promoters** (§4.4).
5. **Phase 4, access control and security** (§4.5, §4.6).
6. **Phase 5, user journeys per role** in a browser (§4.7).
7. **Phase 6, mobile, PWA, performance** (§4.8, §4.9).
8. **Phase 7, unfinished features** decided one by one (§5).
9. **Phase 8, fix and regress.** Fix P0/P1 first, rerun the affected tests, then the full regression list (§6).
10. **Phase 9, launch configuration and the final report** (§7, §8).

Each phase ends with a short entry in the results log (§9) before the next one starts.

---

## 1. What exists (audit, 2026-11-13)

### 1.1 Apps

| App | Path | Stack | Who uses it | Automated tests |
|---|---|---|---|---|
| User app (PWA) | `apps/user` | Vite, React 19, TS | Customers, promoters (`/promote`) | 22 Vitest files |
| Provider app (PWA) | `apps/provider` | Vite, React 19, TS | Sellers, service providers, field experts, event organisers | 1 Vitest file |
| Admin | `apps/admin` | Vite, React 19, JS | Admins (custom claim `admin`) | none |
| Landing | `apps/landing` | static HTML | public | none |
| Backend | `functions` | Cloud Functions v2, Node 24 | everything trusted | 21 `node:test` files (~290 cases) |
| Rules | `firestore.rules`, `storage.rules` | | | 54 rules cases |

All three apps are hardcoded to the **production** Firebase project `eazybuka-v2` and have no emulator wiring. See §2.

### 1.2 Roles

| Role | How it's granted | Where enforced |
|---|---|---|
| Guest | not signed in (guest browsing + guest cart) | user app, rules public reads |
| Customer (`role: "client"`) | sign-up; rules force `client` on create and lock `role` on update | `firestore.rules` |
| Provider / seller / organiser | provider app sign-up, then KYC (`verification/{id}`, `type: identity_kyc`) | functions + rules |
| Field expert | expert application (`type: expert`), live only after KYC | `onVerificationReviewed` |
| Promoter | `promoters/{uid}` add-on to any account, admin-approved (or auto-approve setting) | `functions/src/promoters/*` |
| Admin | custom claim `admin == true`, **plus one hardcoded UID in `firestore.rules`** | rules + each admin callable |

### 1.3 Modules and status

| Module | Status | Notes |
|---|---|---|
| Email-code sign-up, Google sign-in, password reset | Implemented | `startEmailSignup` / `completeEmailSignup`, rate limited |
| Phone verification (Termii) | Implemented | KYC only, no phone sign-in |
| KYC and expert verification | Implemented | admin review → `onVerificationReviewed` |
| Marketplace (products, cart, guest cart, checkout, shipping quotes, coupons, delivery PIN, reviews) | Implemented | escrow → 48h hold → seller wallet |
| Marketplace promoters (campaigns, codes, share links, clicks, commission, withdrawals) | Implemented | spec `docs/specs/0007-marketplace-promoters.md` |
| Wallet (top-up, pay with wallet, history) | Implemented | double-entry ledger |
| Withdrawals and automatic payouts (Paystack transfers) | Implemented | policy: small routine payouts auto, the rest to an admin |
| Treasury, daily reconciliation, two-admin ledger adjustments | Implemented | admin Treasury page |
| Courses (buy, learn, quizzes, exam, grading, disputes, certificates) | Implemented | 85/15 split (EazyBuka 15%) |
| Events and tickets (paid, free, check-in, cancel + refunds, organiser payouts) | Implemented | |
| Field-expert consultations (video via Stream, physical, no-shows, late extensions, reviews) | Implemented | |
| Messaging with access control | Implemented | `checkMessagePermission` |
| Public provider profiles | Implemented, **not merged** | current branch |
| On-demand services (provider matching, booking, service payments) | **Disabled by flag** (`LAUNCH_FEATURES.services = false`) | backend callables still deployed |
| Referrals (Settings → Refer) | **Not implemented, but the UI is live** | `referralCode` is stored and shown with "Referral Program" text; nothing reads it or pays anything (spec 0007 §1) |
| Settings | Mostly implemented | tabs: profile, account, banks, alternative, privacy, refer, other. Each tab is checked in §5 |

### 1.4 Money paths (everything that moves or records money)

Paystack charges, each with a purpose handler run by the webhook **and** by the redirect callback through the same `fulfillPayment`:

| Purpose | Init | Verify (redirect) | Handler file |
|---|---|---|---|
| `wallet_topup` | `initializeWalletTopUp` | `verifyWalletTopUp` | `payments/handlers/wallet-topup.ts` |
| `marketplace` | `placeProductOrder` | `verifyMarketplacePayment` | `payments/marketplace.ts` |
| `course` | `initializeCoursePayment` | `verifyCoursePayment` | `payments/course-payments.ts` |
| `ticket` | `initializeTicketPayment` | `verifyTicketPayment` | `payments/tickets.ts` |
| `consultation` | `initializeConsultationPayment` | `verifyConsultationPayment` | `payments/consultation-payments.ts` |
| `service` (flag off) | `initializePayment` | `verifyPayment` | `payments/service-payments.ts` |

Other money movement: `payWithWallet`, escrow release (`confirmProductOrderReceived`, `verifyProductDeliveryPin`, `adminSettleProductOrder`), `releaseProviderEarnings` (holds), `adminRefundDeliveredProductOrder`, `cancelEvent` + `processEventRefundsJob`, `settleEventPayouts`, `requestWithdrawal` / `approveWithdrawal` / `rejectWithdrawal`, `reconcilePayouts`, `reconcilePendingPayments`, `reconcileLedgerDaily`, `proposeLedgerAdjustment` / `approveLedgerAdjustment`, promoter commission (`promoters/attribution.ts`).

---

## 2. Test environment and safety rules (Phase 0)

### 2.1 Blockers found in the audit

| # | Blocker | Why it matters | Proposed fix | Status |
|---|---|---|---|---|
| ENV-1 | The apps talk only to production (`eazybuka-v2`). No staging project, no emulator switch. | Running the apps locally reads and writes real user data. Any manual test creates real records. | Create a staging Firebase project (e.g. `eazybuka-staging`) and make the apps pick the Firebase config from env (`VITE_FIREBASE_*`), defaulting to staging in dev. | TODO, **needs your decision** |
| ENV-2 | Paystack mode follows the deployed `PAYSTACK_SECRET_KEY`. The functions README says test-mode webhooks only work on a project whose secret is the test key. | Real end-to-end payment tests need a project on Paystack **test** keys, otherwise every test is a real charge. | Staging project gets the test secret key and the Paystack **Test Webhook URL** points at staging's `paystackWebhook`. | TODO (yours): Blaze plan, Paystack test secret on staging, Test Webhook URL. Steps in `docs/qa/staging.md` |
| ENV-3 | Transfers (payouts) in test mode | Paystack test transfers need a test balance and test bank details. | Use Paystack test mode only; never call `approveWithdrawal` on production during testing. | TODO |
| ENV-4 | Third-party services: Stream (video), Termii (SMS), SMTP email, Google Vision (OCR), Sentry | Tests can send real SMS/emails and cost money. | Staging gets its own (or test) keys; Termii and email limited to team addresses. | TODO (yours): staging secrets; Termii optional. `docs/qa/staging.md` step 5 |
| ENV-6 | No Java runtime (`/usr/bin/java` is the macOS stub) | The Firestore emulator needs a JDK, so `test:ledger` (~170 money cases) and `test:rules` can't run. | `brew install openjdk@21` and put it on PATH. | Done 2026-11-13 (JDK at `/opt/homebrew/opt/openjdk@21/bin`, add it to PATH in `~/.zshrc`) |
| ENV-5 | No browser test tool (no Playwright). | Phase 5 journeys need it to be repeatable. | Add Playwright at the repo root, pointed at staging. | Done 2026-11-13: Playwright 1.56 in `e2e/`, runs the three apps on localhost against production (staging via `E2E_MODE=staging`); QA accounts from `functions/scripts/qa-accounts.cjs` |

Until ENV-1 and ENV-2 are done, Phases 1 to 4 run against the **emulators** (which the backend tests already use: Firestore 8181/8282, Storage 9299) and Paystack calls are mocked. Browser journeys wait for staging.

### 2.2 Safety rules (apply to every phase)

- No real charges, real transfers or real refunds. Paystack test mode only.
- No writes to production data. If a step needs production, stop and ask first.
- No secrets printed, logged or committed. Env files are read by variable name only.
- Never delete or edit existing user or financial records to make a test pass.
- Test accounts use a `+qa` email alias and the display-name prefix `QA `, so they are easy to find and clean up on staging.
- `DEMO_MODE` in `functions/src/index.ts` must stay `false` (it is `false` today). Tests that need fast timers set them in the test, not by flipping the flag.

### 2.3 Test accounts (staging)

| Account | Role | Used for |
|---|---|---|
| `qa-customer-1`, `qa-customer-2` | customer | buying, cross-account access attempts |
| `qa-seller-1`, `qa-seller-2` | provider, KYC approved, sells products | marketplace, campaigns, withdrawals |
| `qa-seller-unverified` | provider, no KYC | blocked paths |
| `qa-expert-1` | field expert | consultations, courses |
| `qa-organiser-1` | provider running events | tickets, check-in, cancel |
| `qa-promoter-1`, `qa-promoter-2` | promoter (one is also `qa-seller-2`) | attribution, self-referral |
| `qa-admin-1`, `qa-admin-2` | admin claim | approvals, two-person adjustments |

---

## 3. Baseline (Phase 1)

Run on 2026-11-13 from a clean tree. Results go here; failures get a bug ID in §6.

| ID | Check | Command | Result |
|---|---|---|---|
| BL-01 | Functions type check + build | `cd functions && npm run build` | PASS |
| BL-02 | Functions unit tests | `npm run test:unit` | PASS, 102/102 on the profile branch; 96/96 on `main` + `consultation-pricing.test` |
| BL-03 | Payments/ledger tests (emulator) | `npm run test:ledger` | PASS, 196/196 after #76-#77; 199/199 on `test/security` |
| BL-04 | Firestore + Storage rules tests (emulator) | `npm run test:rules` | PASS, 51/51 (Firestore + Storage); 58/58 with the course and notification rules. Storage rule line 21 logs `Property admin is undefined` for non-admins: it fails closed, so harmless, but `token.get('admin', false)` would silence it |
| BL-05 | User app tests | `cd apps/user && npx vitest run` | PASS, 139/139 in 22 files |
| BL-06 | Provider app tests | `cd apps/provider && npx vitest run` | PASS, 8/8 in 1 file |
| BL-07 | User app build (tsc + vite) | `npm run build` | PASS |
| BL-08 | Provider app build | `npm run build` | PASS |
| BL-09 | Admin build | `npm run build` | PASS (chunk-size warning) |
| BL-10 | Lint, all workspaces | `npm run lint` | FAIL: user 303 errors, provider 243, admin 188. Mostly `no-explicit-any` (346) and unused vars (322); 53 `exhaustive-deps` worth reading. P3 except where a rule hides a real bug (BUG-001) |
| BL-11 | Dependency audit | `npm audit --omit=dev` (root and `functions`) | TODO |
| BL-12 | No secrets in client bundles | grep `dist/` for `sk_`, `PAYSTACK_SECRET`, `STREAM_API_SECRET`, private keys | PASS: only matches are Firebase's `EMAIL_PASSWORD` provider constant and an error-message check; no secret values |

---

## 4. Test cases

### 4.1 Payments (Phase 2, P0 area)

Every case below runs for **each purpose** in §1.4 unless it says otherwise. Existing coverage is mostly `wallet_topup`; the other purposes need the `AUTO+` versions.

| ID | Scenario | Expected | How | Existing coverage | Status |
|---|---|---|---|---|---|
| PAY-01 | Successful payment, redirect verify only | Paid once, entitlement granted once (order / ticket / course access / booking / wallet credit) | AUTO+ / E2E | wallet_topup only | TODO |
| PAY-02 | Successful payment, webhook only (browser closed mid-checkout) | Same result as PAY-01 with no user action | AUTO+ / E2E | wallet_topup only | TODO |
| PAY-03 | Webhook and redirect race | Exactly one fulfilment | AUTO+ | `fulfillment.test` "credits once when the webhook and the callback race" (wallet) | TODO |
| PAY-04 | Same webhook delivered twice | Second is a no-op, `paystack_events` shows it | AUTO+ | partial | TODO |
| PAY-05 | User refreshes the confirmation page / calls verify again | Same `orderId` / `bookingId` returned, nothing new created | AUTO+ / E2E | | TODO |
| PAY-06 | Invalid, missing or tampered webhook signature | 401, nothing stored | AUTO | `fulfillment.test` signature cases | TODO |
| PAY-07 | Amount mismatch (Paystack reports a different amount) | Flagged, no entitlement, admin alert | AUTO+ | wallet only | TODO |
| PAY-08 | Currency mismatch | Flagged, no entitlement | AUTO+ | wallet only | TODO |
| PAY-09 | Abandoned / failed / cancelled charge | Nothing granted, stock/seat released, status shows failed | AUTO+ / E2E | wallet only | TODO |
| PAY-10 | Pending charge | Not marked paid; `reconcilePendingPayments` resolves it later | AUTO+ | | TODO |
| PAY-11 | Unknown or reused reference; reference from another user | Rejected; user B can't verify user A's reference | AUTO+ | unknown ref only | Code review OK: all 6 verify callables check ownership (`verifyTicketPayment` also accepts signed-out callers but returns only order/event IDs). Execution test TODO |
| PAY-12 | Verify called with a reference of the wrong purpose | Rejected ("not a ticket payment" etc.) | AUTO+ | | Code review OK in all 6. Execution test TODO |
| PAY-13 | Client-supplied price / amount / quantity tampered | Server recomputes from Firestore; tampered values ignored | AUTO+ | `tickets.test` | PASS after BUG-002/003 fix (was FAIL). Prices come from Firestore everywhere; marketplace quantities were already validated |
| PAY-14 | Callback URL tampered (open redirect) | `resolveCallbackUrl` rejects non-allowlisted origins | AUTO+ | | Code review PASS (anchored localhost regex + exact allowlist). Note: with no `APP_URL`/`ALLOWED_ORIGINS` set, users are sent to `127.0.0.1` after paying (see §7) |
| PAY-15 | Item sold out / event full between init and payment | No oversell; buyer refunded or flagged per design | AUTO+ | | TODO |
| PAY-16 | Payment timeout (`enforceConsultationPaymentTimeout`, `enforcePaymentTimeout`) | Unpaid bookings expire, late payment still reconciles correctly | AUTO+ | | TODO |
| PAY-17 | Wallet payment (`payWithWallet`) with insufficient balance | Refused, nothing written | AUTO | `ledger.test` "refuses an overdraft" | TODO |
| PAY-18 | Two simultaneous wallet payments draining the same balance | Only what the balance covers succeeds | AUTO+ | | TODO |
| PAY-19 | Paystack fee booked as expense, trial balance stays zero | Books balance after every scenario above | AUTO | several "trial balance" cases | TODO |
| PAY-20 | One real Paystack **test-mode** payment per purpose on staging | Record in `paystack_events` with `processed`, UI shows success | E2E / MANUAL | | BLOCKED (ENV-1/2) |
| PAY-21 | Network killed right after Paystack success, before redirect | Webhook completes it; user sees it on next visit | MANUAL | | BLOCKED (ENV-1/2) |

### 4.2 Wallets, holds and the ledger

| ID | Scenario | Expected | How | Existing coverage | Status |
|---|---|---|---|---|---|
| LED-01 | Every journal balances | Debits = credits | AUTO | `ledger.test` | TODO |
| LED-02 | Replay of the same journal | No double posting | AUTO | `ledger.test` | TODO |
| LED-03 | Marketplace escrow → buyer confirms → 48h hold → seller wallet, once | Released once only | AUTO | `integration.test` | TODO |
| LED-04 | Delivery PIN wrong / reused / from another order | Refused | AUTO+ | | TODO |
| LED-05 | Admin refund before and after delivery | Buyer refunded, seller and promoter shares reversed | AUTO | `integration.test` | TODO |
| LED-06 | Course purchase 85/15 split, can't buy own course | | AUTO | `integration.test` | TODO |
| LED-07 | Event cancelled → full card refunds, organiser never paid; can't cancel twice | | AUTO | `event-refunds.test` | TODO |
| LED-08 | Organiser payout after settlement, once | | AUTO | `payouts.test` | TODO |
| LED-09 | Daily reconciliation flags each mismatch once; Paystack unreachable is recorded | | AUTO | `treasury.test` | TODO |
| LED-10 | Two-person adjustment: same admin can't approve own proposal; can't push wallet below zero | | AUTO | `treasury.test` | TODO |
| LED-11 | Displayed wallet balance = ledger balance for every QA account after Phase 5 | No drift | MANUAL (`audit-wallet-balances.cjs` on staging) | Run 2026-11-17 on production (`functions/scripts/audit-wallet-balances.cjs`, read-only): ledger balances (₦1,500,116 each side), every account's stored balance equals its entries, 25 of 27 wallets match including held earnings; 2 differ (BUG-058) |
| LED-12 | "Total Spending" counts card payments too (old bug B5) | Correct total | E2E | | TODO |

### 4.3 Withdrawals and automatic payouts

| ID | Scenario | Expected | How | Existing coverage | Status |
|---|---|---|---|---|---|
| WD-01 | Withdraw within balance, small routine amount | Sent automatically, marked paid only when Paystack confirms | AUTO | `payouts.test` | TODO |
| WD-02 | Unusual amount / first withdrawal / new bank | Goes to admin approval, never auto-sent | AUTO | `payouts.test` | TODO |
| WD-03 | Over daily limit | Refused | AUTO | `payouts.test` | TODO |
| WD-04 | Transfer fails or is reversed | Money back in wallet, once | AUTO | `payouts.test` | TODO |
| WD-05 | Paystack unreachable | Money stays in transit, retried once, no double send | AUTO | `payouts.test` | TODO |
| WD-06 | Double-click / two simultaneous withdrawal requests | Only one goes through; balance never negative | AUTO+ | | TODO |
| WD-07 | Withdraw to an unresolved / mismatched bank account | Refused by `resolveBankAccount` check | AUTO+ | | TODO |
| WD-08 | Customer (not provider, not promoter) tries to withdraw | Refused | AUTO | `integration.test` | TODO |
| WD-09 | Non-admin calls `approveWithdrawal` / `rejectWithdrawal` | Refused | AUTO+ | | TODO |
| WD-10 | Transfer needing OTP | Parked, admin alerted | AUTO | `payouts.test` | TODO |
| WD-11 | One test-mode transfer end to end on staging | | E2E | | BLOCKED (ENV-1/3) |

### 4.4 Promoters (Phase 3)

| ID | Scenario | Expected | How | Existing coverage | Status |
|---|---|---|---|---|---|
| PR-01 | Apply as promoter, wait for approval; second application, taken handle, bad input refused | | AUTO | `integration.test` promoter profiles | TODO |
| PR-02 | Only admin approves; suspend needs a reason; auto-approve setting works | | AUTO | `integration.test` | TODO |
| PR-03 | Only providers create campaigns, for their own products; discount + commission within limits | | AUTO | `integration.test` | TODO |
| PR-04 | Join open campaign → code; invite-only via invite; removed promoter's code dies and can't rejoin | | AUTO | `integration.test` | TODO |
| PR-05 | Paused / ended / expired campaign codes refused; `endExpiredPromoCampaigns` ends them | | AUTO / AUTO+ (scheduler) | `integration.test` | PASS 2026-11-13: the job ends a campaign past `endsAt` and its code is refused; the (status, endsAt) index exists |
| PR-06 | Self-referral: seller's own code on own products; promoter buying with own code | Refused | AUTO | `integration.test` | TODO |
| PR-07 | Code only discounts its own seller's in-scope items; preview matches the charge | | AUTO | `integration.test` | TODO |
| PR-08 | Commission on delivery only, held, then paid once; refund before delivery pays nothing | | AUTO | `integration.test` | TODO |
| PR-09 | Refund after delivery claws commission back from hold or wallet | | AUTO | `integration.test` | TODO |
| PR-10 | Budget cap: `reject` vs `discount_only` | | AUTO | `integration.test` | TODO |
| PR-11 | Usage limit and per-buyer limit (across all promoter codes in a campaign) | | AUTO | `integration.test` | TODO |
| PR-12 | Webhook retry / duplicate verify does not double commission | One attribution per seller order | AUTO+ | `integration.test` | PASS 2026-11-13: a card order confirmed by webhook, redirect and reconcile at once is fulfilled once; attribution, campaign, member and promoter stats count the ₦400 commission once |
| PR-13 | Promoter withdrawal capped at earned commission, including two simultaneous requests | | AUTO / AUTO+ (concurrency is untested per spec §6) | `integration.test` | PASS 2026-11-13: two ₦2,000 requests at once against ₦3,000 earned (₦5,000 in the wallet): one goes through, the other is told ₦1,000 is left |
| PR-14 | `?ref=` share link remembered 7 days (`attributionWindowDays`) and applied at checkout; tampered / unknown ref ignored | | E2E | `apps/user/src/lib/promo-ref.test.ts` | Unit PASS 2026-11-13 (8 cases: valid/invalid codes, window, admin's shorter window, counted once, cleared after use, blocked storage). Applying it at checkout still needs a browser check |
| PR-15 | Two promoters' links visited: which one wins | Matches the rule in code; **confirm with you** that last-click is intended | E2E | `promo-ref.test.ts` | Code: **last link wins** (pinned by a test). Confirmed as intended 2026-11-13 |
| PR-16 | Click tracking: counted once per browser, rate limited, lag ≤ 5 min (`rollupPromoClicks`) | | AUTO / E2E | `integration.test` share-link | TODO |
| PR-17 | Promoter can't read another promoter's profile, codes, earnings, bank details | | AUTO (rules) | `rules.test` | PASS (existing cases confirmed: profiles, codes, handles, campaigns, members, invites, attributions) |
| PR-18 | Provider dashboard and admin Commission report numbers match the ledger | | MANUAL | PASS 2026-11-17 on production (`functions/scripts/audit-promoter-commissions.cjs`, read-only): 2 promoters, 8 attributions; every held/paid attribution names journals that exist, every paid commission was credited to the promoter's wallet, held total equals the ledger hold (₦475). Report totals: pending ₦1,425, held ₦475, paid ₦12,220, reversed ₦12,220 |
| PR-19 | Promoter notifications and emails (commission, invites) | | AUTO | `promo-notifications.test` | TODO |

### 4.4b Field experts: consultations and courses

Existing coverage (2026-11-13): expert verification, private fields, expertise index, directory stats and rules are tested; a wallet course purchase (85/15 split, can't buy own course) is tested. **Consultations have no tests**, and course exams, grading, disputes and certificates have none.

| ID | Scenario | Expected | How | Existing coverage | Status |
|---|---|---|---|---|---|
| FE-01 | Create consultation request; matching only offers verified experts in that field | | AUTO+ | | TODO |
| FE-02 | Expert accepts; customer pays by card (webhook and redirect) and by wallet | Booking confirmed once; money in escrow | AUTO+ | `consultations.test` | Wallet: PASS after BUG-007 (books once, second tap refused, short wallet refused, overlap and curfew refused). Card: PASS (webhook/redirect race books once; second charge, wrong amount, cancelled request are flagged; a stranger can't verify). Wallet path TODO. Pricing reviewed: rate from `services-catalog`, hours 1–8, quote server-only |
| FE-03 | Payment timeout (`enforceConsultationPaymentTimeout`); a late payment still reconciles | | AUTO+ | | TODO |
| FE-04 | Customer cancels (`cancelConsultationRequest`), expert cancels en route (`cancelPhysicalConsultationEnRoute`) | Correct refund, expert paid nothing or the agreed share | AUTO+ | `consultations.test` | Unpaid cancel: owner only, refused once paid (now atomic). En route only from 3h before (BUG-019). Paid cancellation built per BUG-020 (both sides, all tiers, slot freed, request cancelled) |
| FE-05 | No-show by either side, admin resolution (`resolveConsultationNoShow`, `resolvePhysicalConsultationNoShow`) | Money goes to the right side, once | AUTO+ | `consultations.test` (sweeps) | Sweeps PASS: mutual no-show and expert no-show refund the client in full (expert strike recorded), client no-show pays the expert, sweeps run twice move money once, abandoned physical session refunded. VAT on payout FAIL (BUG-005). No-show claims (`resolveConsultationNoShow`): PASS after BUG-008 (legit claims by either side work; early claims, in-person misuse, strangers and repeats refused). In-person callable reviewed (BUG-009) |
| FE-06 | Late-extension requests accepted / declined (`respondToPhysicalLateExtension`, `respondToProviderLateExtension`) | | AUTO+ | | TODO |
| FE-07 | Session completed → expert earnings held, then released once | Books balance | AUTO+ | | Both-attended session moves to `completed` with money still in escrow: PASS. Approval payout affected by BUG-005; release TODO |
| FE-08 | Only the booked customer and expert get a Stream token for `consult-{requestId}`; a stranger is refused | | AUTO+ | `consultations.test` | PASS after BUG-016/017/018: stranger refused, token scoped to the one call, call events only in the window and online, completion needs both. Real call on devices still TODO (J-08) |
| FE-09 | Consultation review only by the customer, once, after completion | | AUTO+ | | TODO |
| FE-10 | Course card purchase (webhook + redirect, duplicates, mismatched amount) | Access granted once | AUTO+ | wallet path only | TODO |
| FE-11 | Course approval by admin only; unpublished course can't be bought | | AUTO+ | | TODO |
| FE-12 | Quizzes and exam: answers checked server-side, can't submit for another student or retake past the limit | | AUTO+ | `courses.test` | Exam PASS: paid enrollment required, marked against the private key, junk answers score nothing, attempt limit enforced, written exams wait for grading, certificate issued to the student. Module quizzes / in-video checks TODO |
| FE-13 | Expert grades exam; student disputes; rebuttal; admin resolves; certificate issued / revoked and `/verify-certificate/:id` shows the right state | | AUTO+ / E2E | `rules.test` | Certificate rules PASS after BUG-010. Grading, disputes, override, revocation PASS after BUG-013/014: scores 0-100, no self-grading, no re-grade during review, certificate follows the grade, admin revocations stick |

### 4.5 Access control (Phase 4)

| ID | Scenario | Expected | How | Status |
|---|---|---|---|---|
| AC-01 | Customer sets own `role` to `provider`/`admin`, or `verified`, `kycStatus`, `emailVerified`, `phoneVerified`, wallet balance | Denied by rules | AUTO (rules) | PASS 2026-11-13 (`rules.test`: role, admin, KYC, emailVerified, verified, ratings, wallets; `access.test`: an admin-sounding profile field gets no admin access) |
| AC-02 | User A reads user B's orders, wallet, ledger entries, withdrawals, verification docs, messages | Denied | AUTO (rules) + AUTO+ for `getLedgerEntries` | PASS 2026-11-13 after BUG-022 (profiles were readable and listable by everyone). Orders, requests, sessions, doorstep codes, wallets, ledger, withdrawals, verification, conversations: own parties only |
| AC-03 | Seller edits another seller's product, campaign or order status | Denied | AUTO (rules) + AUTO+ callables | PASS (existing `rules.test`: products, campaigns, product orders; callables check the seller) |
| AC-04 | Non-admin calls each admin callable (`approveCourse`, `setPromoterStatus`, `adminRefund…`, `adminSettle…`, `approveLedgerAdjustment`, `runIndexBackfill`, `getTreasuryOverview`, `resolve*Dispute`, `revokeCertificate`, …) | Every one refuses | AUTO+ (loop over all admin callables) | Code scan PASS 2026-11-13: all 21 admin callables call `requireAdmin`/`verifyAdminAuth`. Execution test still PASS 2026-11-13 (`access.test`: all 19 admin-only callables refuse a signed-in non-admin) |
| AC-05 | Non-admin opens admin app routes | Signed out / blocked | E2E | Admin app sign-in now checks only the admin claim (BUG-028); browser check still TODO |
| AC-06 | Every `onCall` checks `request.auth` where it should (≈100 callables) | Audit list; unauthenticated calls refused except the intended public ones (`trackPromoClick`, `checkContactAvailability`, sign-up, password reset) | AUTO+ / code review | Code scan 2026-11-13: 82 of 89 callables check auth. The 7 public ones are sign-up/reset (4), `getNigerianBanks`, `trackPromoClick`, `checkContactAvailability` (BUG-004). Execution test PASS 2026-11-13 (`access.test` finds all 90 callables from their trigger metadata: every one refuses a signed-out caller except the 8 on the public list; a new open callable fails the test) |
| AC-07 | Disabled services feature: service callables still deployed | Decide: refuse while `services` is off, or accept the risk | code review | PASS 2026-11-13: `platform_settings/features.services` (default off) gates createServiceRequest, acceptServiceBooking, initializePayment and wallet service payments; verification and settlement stay open so paid orders can finish (`access.test`) |
| AC-08 | `publicProfiles` exposes only the whitelisted fields; contacts masked in bio | | AUTO | `public-profile.test` | TODO |
| AC-09 | Messaging: can't message someone without a qualifying order/booking | | AUTO+ | Rules PASS 2026-11-13 (non-participants can't read threads or messages; nobody sends as someone else). Starting a conversation isn't gated by a booking in the rules (BUG-026) |
| AC-10 | Storage: can't read others' KYC files; upload type and size limits | | AUTO | `storage-rules.test` | TODO |
| AC-11 | Hardcoded admin UID in `firestore.rules` | Confirm it's intended, or move to claim only | review | Done 2026-11-13 (BUG-028): claim only. **Run `grant-admin.cjs` for every admin before deploying** |
| AC-12 | Collections with no rule (`mail_queue`, `paystack_events`, `emailSignupCodes`, …) are unreadable by clients | | AUTO (rules) | PASS 2026-11-13 (mail queue, Paystack events, sign-up and phone codes, rate limits, holds, clicks, config, payments, withdrawals: closed to clients) |

### 4.6 Security and abuse

| ID | Scenario | Expected | How | Status |
|---|---|---|---|---|
| SEC-01 | Rate limits: sign-up code, password reset, phone OTP, promo clicks, contact form, payment init | Limits hold; refused calls don't count | AUTO (some) + AUTO+ | Reviewed 2026-11-13: 34 callables rate-limited; the rest are one-off state changes. Gap fixed: BUG-030. `getNigerianBanks` caches 24h with a fallback list |
| SEC-02 | Sign-up code brute force (5 tries, 10 min TTL) | Locked after 5 | AUTO+ | PASS 2026-11-13 (`security.test`): 5 wrong guesses burn the code; 10 concurrent guesses are counted one by one; ≤40 guesses/email/day with the resend caps |
| SEC-03 | XSS in names, product titles, bios, messages, reviews, event descriptions | Rendered as text everywhere (incl. admin) | E2E + grep for `dangerouslySetInnerHTML` | PASS 2026-11-13: no raw HTML from user data (the one `dangerouslySetInnerHTML` is chart colours); React 19 blocks `javascript:` hrefs; emails escape every field; notification links fixed (BUG-031) |
| SEC-04 | File uploads: wrong type, huge file, image with script | Refused or harmless | AUTO / MANUAL | PASS 2026-11-13 after BUG-032: per-user folders, 5MB images/docs, 500MB course videos, unknown folders closed |
| SEC-05 | Error messages don't leak stack traces, keys or other users' data | | review + E2E | Light review: callables return human messages; a few rethrow internal error messages (no secrets or other users' data seen). Low risk |
| SEC-06 | Secrets only in Firebase secrets; none in repo history or bundles | | BL-12 + `git log -p` scan | Bundles PASS (BL-12). History FAIL: BUG-029, revoke the two keys |
| SEC-07 | CORS / `submitContactMessage` (`onRequest`) can't be used for spam | | AUTO | PASS: POST only, validated fields, 5/hour per IP, max 5 instances (`contact.test`) |
| SEC-08 | Firebase App Check / API key restrictions | Decide whether to enable before launch | review | All apps initialise App Check (reCAPTCHA v3) only if `VITE_RECAPTCHA_SITE_KEY` is set; server is in monitor mode. Set the key in all three Vercel projects, watch logs for "called without a valid token", then set `config/security.enforceAppCheck = true` |

### 4.7 User journeys (Phase 5, browser)

Run on staging with the QA accounts, first on desktop Chrome, then on a phone (§4.8). Each journey is one Playwright spec where practical.

| ID | Journey | Role | How | Status |
|---|---|---|---|---|
| J-01 | Guest browses marketplace, events, courses, experts, provider profiles; adds to guest cart; signs up; cart is merged | guest → customer | E2E | Browse and cart merge PASS 2026-11-17 on production (`user.journey-26-guest`): signed out, dashboard, marketplace, events, courses, experts, a seller profile and a product page all open with no sign-in wall and no page errors; the guest's cart stays on the device (`eb.guestCart`); on sign-in it merges into the account cart the customer already filled on another device as one line with quantity 2, and the device copy is cleared. The email-code sign-up is J-02 |
| J-02 | Email-code sign-up, sign-out, sign-in, Google sign-in, forgot password | all | E2E | TODO |
| J-03 | Customer buys products from two sellers with a promoter code, pays by card; seller ships; buyer confirms / gives PIN; reviews product | customer, seller | E2E | PASS 2026-11-13 on production (Playwright `journey-1` to `journey-5`): seller lists a product and opens a campaign, promoter joins (code QAPROMO-QA), buyer arrives by share link, code applied (₦5,000 → ₦4,750), Paystack test card, order in escrow, webhook processed, seller accepts and dispatches, buyer confirms, ₦4,275 to the seller's hold and ₦475 to the promoter's. Found BUG-033/034/035/036. Platform fee added 2026-11-13 (5%, see below) |
| J-04 | Customer tops up wallet, pays for an order by wallet | customer | E2E | PASS 2026-11-13 on production (`journey-6`): ₦10,000 top-up by Paystack test card credited once (webhook + redirect); wallet-paid order in escrow, wallet down exactly ₦5,000 |
| J-05 | Customer buys a course, learns, passes quiz, takes exam, expert grades, certificate issued and verifiable at `/verify-certificate/:id`; dispute path | customer, expert | E2E | PASS 2026-11-13 (`provider.journey-11-course`, `admin.journey-12-approve-course`, `user.journey-13-course`): expert builds a course in the wizard → pending review, answers kept out of the public doc → admin approves → customer pays ₦1,000 by card → expert's ₦850 (85%) held 48h → lesson, module quiz, exam 100% → certificate issued, verifiable signed out. Found BUG-037 (fixed). Grading and disputes added and passing after BUG-038 (2026-11-14). Card payments confirmed by the webhook paid the expert 95% until `processPaystackEvent` is redeployed: it was missing from the #84 deploy list |
| J-06 | Organiser creates a paid event (3-step wizard); customer buys ticket; organiser checks the ticket in; second check-in refused; free ticket claim | organiser, customer | E2E | PASS 2026-11-13 on production (`journey-7` to `journey-10`): organiser creates a ₦5,000 event (3-step wizard), admin approves, buyer pays ₦5,644 (5,000 + 5% fee + VAT) by test card, 1 valid ticket, stock 100 → 99, organiser checks it in, second scan refused. Free tickets: emulator tests |
| J-07 | Organiser cancels an event → buyers refunded | organiser | E2E | PASS 2026-11-14 on production (`journey-7/8/9` then `provider.journey-24-event-cancel`): ₦5,644 card ticket sold; organiser cancels with a reason → event `cancelled`, ticket `cancelled`, full ₦5,644 refund started with Paystack at once (refund 19159801), Paystack confirmed it 24 min later (test mode) → order `refunded`, organiser never paid, Cancel button gone. No bugs |
| J-08 | Customer books a video consultation, pays, both join the Stream call; late joiner; review | customer, expert | E2E + MANUAL (two devices) | PASS 2026-11-14 on production (`journey-18` to `journey-23`), with BUG-041/042/043 fixed and deployed (#87). Request → accept (1-min window) → card ₦2,200 (page = charge) → **call**: both join from the user and provider apps (fake camera/mic), video both ways, overlap heartbeat, rejoin keeps the countdown → sweep completes it 10 min after the hour → customer approves (BUG-043) → expert ₦1,700 (85%) held 48h → 5-star review, once. **Late joiner**: expert 16 min late → customer offered extension or 25% refund, keeps the end time (answer taken once, end unchanged) → sweep: ₦550 (25%) to the customer's wallet, expert ₦1,200 (75% of the fee at 80%). Real two-device call (phones) still MANUAL |
| J-09 | Physical consultation: en-route cancel, late extension, no-show resolution | customer, expert | E2E | En-route cancel run 2026-11-17 on production (`user.journey-30-physical-enroute`): both browsers placed in Abuja by GPS (physical requests need the expert nearby; the provider app saves the expert's position on sign-in) → in-person request matched and accepted → booked about an hour ahead, ₦7,200 incl. ₦5,000 transport, card → expert taps I'm On My Way → client taps Cancel Trip. PASS after BUG-054's deploy (expert ₦5,000 transport, customer ₦2,200 back); the rerun also found BUG-055 (cancelled booking kept blocking the expert's hour). Late start: BUG-053 fixed (emulator), browser run after deploy. No-show claim after 15 min: emulator-tested (FE-05) **Late start PASS 2026-11-17 on production** (`journey-31`, order `JfxMlObl…`): booked 18:50 WAT, ₦7,200 with ₦5,000 transport; expert set off, arrived 16 min late, entered the 6-digit code from the customer's screen (BUG-057); customer kept the end time (BUG-053); expert finished → `provider_late_25_refund`: customer ₦550 (25% of the session, BUG-056), expert ₦6,200 (₦1,200 + ₦5,000 transport), EazyBuka ₦450. All in-person paths now pass |
| J-10 | Provider sign-up → KYC (phone OTP via Termii, ID upload, OCR date) → admin approves → Verified badge on listings and public profile | provider, admin | E2E | TODO |
| J-11 | Expert application → approved before / after KYC (`awaitingKyc`) | expert, admin | E2E | TODO |
| J-12 | Seller adds product with shipping rates, edits, unpublishes | seller | E2E | PASS 2026-11-17 on production (`journey-1` then `provider.journey-25-product-edit`): seller edits title and price (₦5,000 → ₦6,000, buyer sees it), quick edit stock 0 → `out_of_stock` (buyer sees Out of stock, Buy Now disabled) and back to 5 → `active`; unpublishes (draft: gone from search; old link shows it unavailable after BUG-044), republishes (back in search), deletes |
| J-13 | Seller creates campaign, invites promoter; promoter applies, is approved, accepts, shares link; a buyer uses it; commission appears, is held, released, withdrawn | seller, promoter, admin | E2E | PASS to the 48h hold 2026-11-13 (`journey-1/2/5`); hold release and promoter withdrawal covered by emulator tests |
| J-14 | Seller withdraws earnings (auto path and admin-approval path) | seller, admin | E2E | TODO |
| J-15 | Messaging between customer and seller / expert; blocked when not allowed | all | E2E | Marketplace chat PASS 2026-11-17 on production, on the rules deployed that day (`user.journey-27-messaging`): a buyer with no prior chat messages the seller from their profile → thread created by `openConversation` with exactly the two of them → seller answers from the provider app's inbox → buyer sees the reply live; a third customer opening the chat link sees no messages and is not added. Consultation chats: covered by `chat.test` (emulator) |
| J-16 | Notifications: in-app, push (FCM), email for each key event | all | MANUAL | TODO |
| J-17 | Admin: users, verification queue, courses approval, events, marketplace coupons, promoters, commission report, wallets, treasury, two-admin adjustment | admin | E2E | In progress 2026-11-17. Treasury overview PASS (`admin.journey-33-treasury`): every platform account, the wallets total, provider holds and open alerts on the admin's screen equal the ledger. Commission report PASS (PR-18). Wallets vs ledger: BUG-058 (two October credits never journalled; repair by your admins). Course, event and dispute approvals: PASS earlier (`admin.journey-8/12/17`). Pages: crawl clean (J-18). Two-admin adjustment: done for real by your admins for BUG-058 |
| J-18 | Every page in every app loads with no console errors; every primary button and link works; data persists after refresh | all | E2E crawl | PASS 2026-11-17 on production (`user.journey-29-crawl`): signed in as each role, follows every in-app link from the dashboard; user app 36 pages, admin 70 pages, provider 12 (its navigation is mostly buttons, not links) with no uncaught errors, console errors, not-found or blank pages after BUG-049/050/051. Findings land in `e2e/test-results/crawl-<app>.json` with the page that linked to each |
| J-19 | Services (flag off): no entry point visible anywhere; direct URLs to `/services/*` don't break | customer | E2E | PASS 2026-11-17 on production (`user.journey-28-services-off`): no visible link to `/services` on dashboard, marketplace, cart, orders or experts, or in the menu; five old service links (list, book, detail, match result, payment summary) land on the dashboard with no page errors; a guest's old link asks them to sign in first; provider app: no Service Catalog in the Partner menu, `/service-provider` links go to the dashboard. Copy still advertises services on the sign-in pages (BUG-048) |

### 4.8 Mobile, PWA, UI

| ID | Check | How | Status |
|---|---|---|---|
| UI-01 | Every page at 360 px, 390 px (iPhone), 768 px, 1280 px: no horizontal scroll, nothing cut off, safe-area insets respected | E2E screenshots + MANUAL | Automated part PASS 2026-11-17 (`user.layout`): 16 user-app pages signed in, 5 signed out and 8 provider pages at 360, 390, 768 and 1280 px, no sideways scroll or content off the right edge (fails name the element); screenshots in `e2e/test-results/layout/`. Found and fixed BUG-052. Safe-area insets on a real iPhone: MANUAL (UI-02) |
| UI-02 | Real devices: one Android Chrome, one iPhone Safari | MANUAL | TODO |
| UI-03 | PWA install, offline page, service-worker update doesn't strand users on an old build | MANUAL | TODO |
| UI-04 | Forms: required fields, inline errors, disabled submit while sending (no double submit) | E2E | TODO |
| UI-05 | Loading, empty and error states on every list page | E2E | TODO |
| UI-06 | Paystack checkout on mobile and back-navigation after it | MANUAL | TODO |

### 4.9 Performance and reliability

| ID | Check | How | Status |
|---|---|---|---|
| PERF-01 | Lighthouse (mobile) on landing, dashboard, marketplace, product page | E2E | Measured 2026-11-17 (`user.page-speed`, production build of the user app, Pixel 7, slow 4G 1.6 Mbps/150 ms, CPU ×4, cold cache; Lighthouse itself couldn't be downloaded here, so the same metrics are read in Chrome). Found that **every page waited ~1.3 s on mobile for Google's sign-in helper** (`getAuth()` loads apis.google.com + an iframe before reporting who's signed in): fixed with `initializeAuth` without it, the helper passed only to the Google sign-in calls (user and provider apps; Google popup still opens). LCP after: sign-in 3.6 s (was 5.0), dashboard 3.7 (4.7), marketplace 3.5 (4.5), product 4.9 (5.6), events 5.9 (6.2), courses 5.4 (6.3); FCP 0.7 s, CLS 0, TBT 120–200 ms everywhere. Product/events/courses are now limited by images that load after the data: default pictures fetched at 800–1200 px for ~400 px cards, organisers' uploads at full size. Budgets in the test: LCP ≤ 4 s on code-bound pages, ≤ 7 s on image-bound ones (no regressions), CLS ≤ 0.1, TBT ≤ 600 ms. Then (your go-ahead): default pictures right-sized (cards 600 px q60, course header 1000 px with modern formats instead of a plain 1200 px JPEG, sign-in slides 1000 px and not downloaded on phones where the panel is hidden), preconnects to Firestore, Storage and Unsplash, and the product page no longer waits for related products. Measured effect: courses 3.5 s (its LCP is now text); others within run-to-run noise (±1 s on this profile). Product page (2026-11-17, your go-ahead): it showed nothing until a server read finished. Now it shows the first copy it has: the product the card was showing (**0.27 s after a tap** from the marketplace, search, dashboard or related items), the device cache for returning visitors (**1.1 s**), then the server copy. Layout shift 0.099 → **0.000** (the loading skeleton's boxes were reused and moved into the page's places; it now matches the page's layout and is replaced rather than moved). Cold visits from a shared link still wait for Firestore (~5–8 s on this profile, varying with Google's response time). The page-speed test now gates LCP only on sign-in/dashboard/marketplace (≤ 4 s, steady at 3.5–3.8 s), and CLS/TBT on every page; data-bound pages' LCP swung 3–5 s between identical runs and is reported, not gated; uploads: the apps already compress public pictures before upload (`compressImage`, since 2026-11-12: 1600 px, WebP q0.82; new uploads are 56–87 kB). Six older pictures predate it (358–1,940 kB); three are still shown (a course thumbnail, an event banner, a product photo). `functions/scripts/recompress-public-images.cjs` re-compresses those the same way (dry run: 447 → 32 kB, 447 → 32 kB, 358 → 29 kB, same dimensions) and points the documents at the copy, keeping the originals. **Waits for your `--apply`** |
| PERF-02 | Bundle sizes for each app | build output | Measured 2026-11-17 (production builds). Downloaded on the first visit, gzipped: user app **1.06 MB** (3.6 MB JS), provider app **1.17 MB** (4.1 MB JS), admin 0.45 MB (1.7 MB). Each app is one main file: every page loads up front; only the call page is split. User app breakdown (minified, from the build's source map): app pages ~1 MB (orders 150 kB, field-expert 92, courses 89, marketplace 80, **paused services 77**), Firestore 414 kB (+ re2js 146 kB it pulls in), Stream video client **276 kB** (only calls need it), leaflet **151 kB** (only map screens), react-dom 213 kB, Firebase Auth 128 kB, zod 89 kB, Sentry 68 kB. Recommendation: route-level lazy loading, Stream and leaflet only on the pages that use them; expected ~40% off the first download. **Done 2026-11-17 for the user and provider apps** (your go-ahead): every page lazy, a content-area loader, and the app-wide call provider loads the Stream screen only for calls. User app first visit: ~1.7–1.8 MB JS on dashboard/marketplace/product/sign-in (was 3.6 MB), CSS 277 kB (was 413); provider main file 1.63 MB (was 4.09 MB). Checked: unit 155/155, smoke + guest cart desktop and phone, seller listing/edit, crawls (user 33 pages, provider 12) clean, provider layouts at 4 widths. Admin app (0.45 MB gz, staff on laptops) left as is |
| PERF-03 | Slow 3G / offline: actions fail clearly and can be retried | E2E (network throttling) | TODO |
| PERF-04 | Cold-start time of the hot callables (checkout, verify) | staging logs | TODO |
| PERF-05 | Function capacity: `HOT_OPTIONS`, 10-instance default vs the 20 vCPU quota | review | TODO |
| PERF-06 | Every scheduled job runs and finishes on staging (logs) | staging logs | TODO |
| PERF-07 | Firestore indexes deployed for every query (no "requires an index" errors during Phase 5) | logs | TODO |
| PERF-08 | Sentry receives errors from all three apps; email `failed` queue alerting works | MANUAL | TODO |

---

## 5. Unfinished features: finish, disable or defer (Phase 7)

| Feature | Today | Recommendation | Your decision |
|---|---|---|---|
| Referrals (Settings → Refer) | UI promises a "Referral Program" and share link; nothing rewards anyone | **Hide the tab before launch** (it misleads users), or reword as "Invite a friend" with no reward promised | |
| On-demand services | Flag off in the UI; backend still live | Keep off; make service callables refuse while the flag is off (AC-07) | |
| Settings tabs (profile, account, banks, alternative, privacy, other) | To be walked through in J-18 | Any tab that doesn't save → hide it | |
| Public provider profiles | Built on this branch, not merged | Merge after this branch's tests pass | |
| Commission clawback after payout when the wallet is empty | Admin settles with a ledger adjustment (spec 0007) | Defer; document the admin procedure | |
| Retire `marketplace_coupons` | Old collection still read as a fallback | Defer unless it shows up in a bug | |
| Privacy policy and terms | `apps/landing/policy.html` exists | Review the content before launch | |

---

## 6. Bug log

Severity: **P0** security or money integrity · **P1** core journey broken · **P2** important, has a workaround · **P3** cosmetic

| Bug | Found by | Sev | Summary | Repro | Fix (commit) | Retest |
|---|---|---|---|---|---|---|
| BUG-002 | PAY-13 review | **P0** | Paid tickets: per-tier `quantity` from the client is never checked to be a positive whole number (`functions/src/payments/tickets.ts:49-58`, only the total is checked). A fraction is charged pro rata but the issue loop (`for q < quantity`) still issues a whole ticket; a negative quantity on an expensive tier cancels out the price of cheap ones and *adds* stock back to it. | `initializeTicketPayment` with `selectedTiers: [{tierId: VIP(₦50k), quantity: 0.1}]` → charged ₦5k + fees, 1 VIP ticket issued. Or `[{Regular ₦5k, 11}, {VIP ₦50k, -1}]` → charged ₦5k, 11 tickets, VIP stock +1. Both shapes need a failing emulator test before the fix | Branch `fix/ticket-quantity`: `checkTicketQuantity` (whole number, 1 to the tier's `maxPerOrder`, max 100), each tier once per order, and fulfilment flags old pending payments with bad lines. `test/tickets.test.ts`: 9 of 11 fail on the old code, all pass with the fix | PASS 2026-11-13 |
| BUG-003 | PAY-13 review | P2 | Free tickets: `claimFreeTicket` takes `quantity` with no whole-number or upper-bound check (negative inflates stock, 0.5 issues 1 ticket and leaves fractional stock), the stock check is outside the transaction (oversell under concurrency), and there is no per-user cap | `claimFreeTicket({quantity: -50})` | Same branch: quantity checked, stock re-checked inside the transaction (race test). **Not done:** a per-user cap on free tickets (product decision) | PASS 2026-11-13 |
| BUG-005 | FE tests | **P1, needs your decision** | Every consultation pays the expert 95% of what the client paid, **VAT and the 2.5% fee included** (`settleOrderEscrow` and the no-show sweeps fall back to `totalAmount * 0.95` because consultation orders have no `pricing`). On an online session the platform keeps 5% but owes 7.5% VAT, so `vatOnRetainedKobo` caps VAT payable at what's left: the books show less VAT than was collected, and the expert is paid more than their fee | 1h online at ₦5,000/hr: client pays ₦5,500 (5,000 + 375 VAT + 125 fee); expert gets ₦5,225; VAT payable ₦275 instead of ₦375. `consultations.test` "records all the VAT…" (marked `todo`) | Decided 2026-11-13: expert gets 95% of the consultation fee plus transport, never VAT or the 2.5% fee. `consultationExpertPayout` (`src/shared/pricing.ts`) used by completion, all no-show paths and the late-expert split (90% of the 75% left); new bookings store `transportFee`. Old orders are read back from their quote. En-route cancellation allowance unchanged | PASS 2026-11-13: `consultations.test` VAT check now passes (₦375 recorded, expert ₦4,750), late-expert case added, 6 unit tests in `consultation-pricing.test` |
| BUG-006 | FE tests | P2 (test reliability) | `integration.test` wiped `projects/not-a-project` instead of its own data, because `functionsTest()` overwrites `GCLOUD_PROJECT` before `before()` reads it. Any earlier test file leaving money in escrow made the marketplace checks fail | add any test file that leaves a paid booking, sorted before `integration` | `PROJECT_ID = "demo-easybuka-ledger"`, like the other files | PASS 2026-11-13 |
| BUG-007 | FE-02 | P1 | Wallet-paid consultations (`payWithWallet`) skipped the curfew and double-booking checks that card checkout runs, so two clients could book the same expert for overlapping times (the app only checks the curfew on the phone, and nothing checks overlaps) | client A wallet-pays 10:00, client B wallet-pays 10:30 the same day with the same expert → both booked | `assertConsultationSlotBookable` shared by both checkouts | PASS 2026-11-13 (`consultations.test` wallet section) |
| BUG-008 | FE-05 | **P0** | `resolveConsultationNoShow` (1) accepted a client-supplied `elapsedWaitSeconds: 600` as proof of waiting, (2) counted the wait from a call-room join that can happen any time before the session, and (3) didn't check the session type. A client could take a full refund and strike the expert at any time, including after an in-person visit (no call room, so "the expert never joined"); an expert could join early and take full pay before the session began | client: `resolveConsultationNoShow({orderId, elapsedWaitSeconds: 600})` on any unsettled booking → 100% refund + strike | Online only; wait counted from the later of the scheduled start and the caller's server-recorded join; client input ignored. No app sent `elapsedWaitSeconds` | PASS 2026-11-13 (3 abuse tests fail on the old code) |
| BUG-009 | FE-05 review | P3 | In-person "client didn't show" relies on GPS sent by the expert's phone (spoofable), and skips the distance check when the order has no client location | | Known limit of GPS checks; consider requiring a photo or the client's confirmation | |
| BUG-010 | FE-12/13 | P1 | Course rules: (1) a student could create their own enrollment as 'unpaid' with any other fields; payment merges into it (`merge: true`), so a planted `certificateId` survived, and on passing, `submitCourseExam` overwrote **that** certificate's grade (another student's); (2) `certificates` allowed `list` to anyone signed out, exposing every student's name, course and grade; (3) a course author could reset `enrolledCount` to 0, which unlocks price and exam changes after students enrolled | (1) create `courseEnrollments/{me}_{course}` with someone's `certificateId`, buy, pass. (2) list `certificates` signed out | Enrollments created only by the server/admin (no app creates them); certificates: `get` public, `list` admin only; `enrolledCount` locked for authors; the exam only updates a certificate issued to the same student and course | PASS 2026-11-13 (`rules.test` 4 new, `courses.test` 6 new; all fail on the old code) |
| BUG-011 | FE-12 review | P3 | Exam answer keys are kept out of the public course document only by the provider app (`createCourseDocument` strips `correctOptionIndex`); rules don't enforce it, and `updateCourseDocument` (unused) would not strip | | Check production: no `courses` doc should have `correctOptionIndex` in `examConfig.questions` or module quizzes. Delete `updateCourseDocument` or make it strip | |
| BUG-012 | FE-13 review | P1 | Any signed-in user could create a notification in anyone's inbox (`users/{uid}/notifications`: `allow create: if isSignedIn()`), with any title and link | create `users/{victim}/notifications/x` {title: "Payout failed", link: "https://…"} | Create only by the owner or an admin; server notifications use the Admin SDK | PASS 2026-11-13 (`rules.test`) |
| BUG-013 | FE-13 | P2 | Grade disputes bypassed the server: the rules let a student write the dispute fields, and the user app fell back to writing them whenever `flagExamGradeDispute` refused (ungraded exam, already open) | dispute an ungraded exam in the app | Rules: dispute fields server-only; app: no fallback, server error shown | PASS 2026-11-13 |
| BUG-014 | FE-13 | P2 | Grading: scores weren't validated (250%, −5); an expert could re-grade during an admin's dispute review; re-grading to a fail left the certificate valid; the admin override issued `EB-CERT-<year>-<4 digits>` with `set()`, so a collision overwrote another student's certificate | grade 30% after an 80% pass → enrollment failed, certificate still valid | `parseExamScore`, `syncCertificateWithGrade` (revoke on fail, reinstate only regrade revocations), one id generator + `create()` | PASS 2026-11-13 (`courses.test`) |
| BUG-015 | FE-10 | P3 | Card checkout let an author buy their own course (wallet checkout refused), then grade themselves a certificate | | Same check as wallet | PASS 2026-11-13 |
| BUG-016 | FE-08 | **P0** | `syncConsultationCallEvent` accepted `joined`/`completed` from either side at any time and for in-person sessions: an expert could mark a session completed days early, or an in-person one without the doorstep code, and it was paid out by auto-approval 24h later | expert: `syncConsultationCallEvent({orderId, event: "completed"})` the day after booking | Online only; inside the booked window; `completed` needs both sides joined | PASS 2026-11-13 |
| BUG-017 | FE-08 | **P0 (verify in production)** | `getStreamVideoToken` wrote `callStartedAt` and then read the session in one transaction; Firestore refuses reads after writes, so the first token for every consultation failed and `callStartedAt` was never set (in the code since 2026-09-29) | first participant opens the call | Both reads first | PASS 2026-11-13. Check function logs for "reads to be executed before all writes" |
| BUG-018 | FE-08 | P2 | Video tokens were user tokens, valid in any call of the `default` type; call ids are predictable (`consult-{requestId}`) | | `generateCallToken` scoped to the booking's call, for consultation and service calls | Token claims PASS 2026-11-13. **Needs a real two-device call on staging (J-08) before launch** |
| BUG-019 | FE-04 | P2 | An expert could mark themselves en route any time before an in-person session; a client who then cancelled paid the transport allowance. Cancelling an unpaid request wasn't atomic with payment | | En route from 3h before the start (`EN_ROUTE_EARLIEST_HOURS`); cancellation re-checked in a transaction | PASS 2026-11-13 |
| BUG-020 | FE-04 | P2, **product decision** | After paying, a client can't cancel a consultation themselves until the expert is en route ("contact support"); online sessions have no cancellation at all | | Decided 2026-11-13 and built (`cancelPaidConsultation`, `shared/cancellation.ts`): client gets 100% back 24h+ ahead, or within 30 min of paying if the session is 3h+ away; later, 75% of the session price back (transport in full), the expert gets 95% of the forfeited fee share; en route, the travel allowance; the expert cancelling always refunds in full and records a strike. Refunds go to the wallet, or back to the card when the client chooses it (or the expert cancels a card booking): `payments/consultation-refunds.ts`, via refunds in transit, settled by the `refund.*` webhook or a 15-minute sweep, credited to the wallet after 5 failed attempts. Buttons in both apps preview the refund before confirming | PASS 2026-11-13 (8 unit + 5 emulator tests). Not yet tried in a browser (no staging, ENV-1) |
| BUG-021 | PR review | P3 | `marketplace_coupons` (old coupon fallback) allowed public reads, so anyone could list every code, including ones meant for a few customers | list `marketplace_coupons` signed out | Read by admins and the backend only; checkout already uses `validatePromoCode` | PASS 2026-11-13 (`rules.test`) |
| BUG-022 | AC-02 | **P1 (privacy)** | `users/{uid}` was readable, and listable, by any signed-in account: every customer's and provider's email, phone, precise home location and KYC status | `runQuery` on `users` signed in as anyone | Owner and admins only. The seller chat header now reads `publicProfiles`. Paused service screens (radar map, match result, service order rating) read other profiles inside try/catch and now skip that detail | PASS 2026-11-13 (`rules.test`) |
| BUG-023 | AC-02/03 | P2 | Provider queues (`users/{uid}/incomingBookings`, `incomingConsultations`): anyone could add entries to any provider's queue; a collection-group rule let anyone read every provider's consultation queue (client names, addresses); a provider could plant an entry for a request never offered to them and accept it | create `users/{provider}/incomingConsultations/x` | Only Cloud Functions create entries; the owner reads and updates; the collection-group rule is gone | PASS 2026-11-13 |
| BUG-024 | AC-03/07 | P2 (P1 when services return) | A client could edit any field of their own `serviceRequests` doc, including the service prices the payment is computed from | update `services[0].price` then pay | Clients may only cancel (`status: cancelled` + reason) | PASS 2026-11-13 |
| BUG-025 | AC-12 | P3 | `admins` could be listed by any signed-in user | | Each user reads only their own entry; admins list | PASS 2026-11-13 |
| BUG-026 | AC-09 | P3 | Any participant can create a conversation naming anyone as the other participant, so the "must have a booking" check (`checkMessagePermission`) is only enforced by the apps | | Threads created and joined only by `openConversation` (`functions/src/conversations.ts`): buyer↔seller (public profile), seller↔past buyer, client↔expert/provider on a request or order; server-side names. Rules: no client create, participants can't change, updates limited to preview/read markers | PASS 2026-11-13 (`chat.test` 8, `rules.test` 4) |
| BUG-027 | AC-09 | **P1 (privacy)** | Any signed-in user could add themselves to any chat whose id they knew and read every message (the update rule accepted a participant list that included the caller). Ids are request/order ids or `market_<uid>_<uid>`, so buyer–seller threads were derivable from two uids. Anyone could also post into any thread and read anyone's typing status | `update conversations/{id} {participants: [...existing, me]}`, then read messages | Fixed with BUG-026: parties added only by `openConversation`; message create and typing need membership | PASS 2026-11-13 (`rules.test`: all 4 chat cases fail on the old rules) |
| BUG-028 | AC-05/11 | P3 | Admin access checks disagreed: rules and functions also accepted one hard-coded uid; the admin app let in two hard-coded uids, two emails and **any email containing "admin"** (they reached the screens, then the rules refused their data) | sign in to the admin app as notadmin@example.com | One source everywhere: the `admin` custom claim (`functions/scripts/grant-admin.cjs`). The old uid only receives alerts (`ALERT_RECIPIENT_UID`) | PASS 2026-11-13 (`access.test`) |
| BUG-029 | SEC-06 | **P1 (needs your action)** | Two service-account private keys are in the git history (repo is private, but anyone with repo access has them): `firebase-adminsdk-fbsvc@eazybuka-v2` (key id `d7eb10e5…`, full Firestore/Auth/Storage admin) and `vision-api-service@eazybuka-v2` (`242bc099…`), committed 2026-07-22 and 2026-09-14. Also a Paystack **test** secret key | `git log --all -p -- '*service-account.json'` | **Revoke both keys** in Google Cloud → IAM → Service accounts → Keys, and roll the Paystack test key. Nothing deployed uses them; the local admin scripts now use the gcloud sign-in (`scripts/admin-app.cjs`) | Scripts done 2026-11-13; key revocation TODO |
| BUG-030 | SEC-01 | P2 | `extractTextFromImage` / `extractDateFromDocument` call Google Vision (paid) for any signed-in user with no limit | loop the callable | `document_ocr` rate limit: 10/min, 40/day per account | PASS 2026-11-13 (`security.test`) |
| BUG-031 | SEC-03 | P3 | Notification links went straight to `window.location.href` (toast) and `clients.openWindow` (service worker): a `javascript:` link would run in the app, an outside URL would open another site from a notification. Only reachable via a notification the server or an admin wrote (BUG-012) | notification `{link: "javascript:…"}` | `toInternalPath` / `internalPath`: same-origin paths only, in both apps | PASS 2026-11-13 (`notification-routes.test`) |
| BUG-032 | SEC-04 | P3 | Storage accepted any `image/*`, including SVG (can carry script) in public folders (products, profile photos, course/event images) | upload `image/svg+xml` to `products/{me}/x.svg` | Photo formats only (jpeg/png/webp/gif/heic/heif/avif) | PASS 2026-11-13 (`storage-rules.test`) |
| BUG-033 | J-03 | **P0** | Buy Now / Add to Cart saved nothing for a product without variants: the cart line had `variantId: undefined`, which the Firestore client SDK rejects. The provider form has no variants, so most products were affected. Buy Now then opened the (empty) cart, hiding the error | Buy Now on any product without variants | `addToCart` drops undefined fields; Buy Now only opens the cart once the item is in it | PASS 2026-11-13 (`cart-add.test` fails before; production re-check) |
| BUG-034 | J-03 | P3 | The cart's order summary adds "VAT (7.5% Estimate)" to products (₦5,000 → ₦5,375), but checkout and the server charge no VAT on marketplace orders (₦5,000) | add a product, compare cart and checkout totals | Drop the VAT estimate for product lines in the cart summary | |
| BUG-035 | J-03 | P2 | Checkout's profile pre-fill landed after the buyer typed and overwrote Name/Phone (with blanks: it read `fullName`, which profiles don't have), so Pay was blocked with "Please fill out this field" | type name and phone right after checkout opens | Pre-fill only empty fields; name from first + last name | PASS 2026-11-13 (J-03 journey) |
| BUG-036 | J-03 | P3 | A just-paid order shows "ORDER PLACED" but its tracking card says "Packaging in progress: seller has confirmed your order" before the seller has done anything | pay for an order, open it | Show the tracking step that matches `deliveryStatus` | |
| BUG-037 | J-05 | **P1** | On desktop the course player's video box was `lg:static`, so its absolutely positioned layers (the "Lecture Video Being Prepared" screen and the player controls) covered the whole window. Learners couldn't click "Mark as Completed", the tabs or the exam on a lesson without video, and the controls sat at the bottom of the screen on every lesson | Desktop, any course, open `/courses/:id/learn` | `course-player.tsx`: `sticky lg:relative` | PASS 2026-11-13: J-05 completes the lesson, quiz and exam on desktop |
| BUG-038 | J-05 | P2 | The course wizard could only add multiple-choice exam questions, so every exam was auto-marked and expert grading and grade disputes couldn't be reached from the apps | Upload a course: step 3 had no question-type choice | Each exam question now has an answer type: *Multiple choice (marked automatically)* or *Written answer (you grade it)*. A written question has no options or answer key; the server already marks such exams `needs_review` | PASS 2026-11-14 on production: written question saved without options or key → exam waits for grading → expert grades 60% (below the 70% pass mark, no certificate) → student disputes → expert replies → admin overrides to 80% via `resolveExamGradeDispute` → certificate issued and verifiable signed out (`provider.journey-14-grade`, `user.journey-15-dispute`, `provider.journey-16-rebuttal`, `admin.journey-17-resolve-dispute`) |
| BUG-039 | J-08 | **P1** | Online consultation requests were offered only to experts within 10–15 km of the client, and never to experts with no saved location. The app falls back to an Abuja location when the client has none, so every online request was limited by distance. On production a request in *Hairstyle* reached 1 of 3 verified experts and expired | QA customer requests an online *Hairstyle* session → `no_experts_available`; the QA expert (no location) was never offered it | `notifyNearbyFieldExperts`: online sessions go to every available expert in the field, nearest first, unknown distance last; in-person keeps the 10/15 km radius | PASS 2026-11-14: `expert-matching.test` (online: near, 530 km away and no location all offered; in-person: only within 15 km) |
| BUG-040 | J-08 | P2 | The request window's price estimate left out the 2.5% platform fee (and didn't mention transport), so it showed less than the charge: ₦2,150 shown, ₦2,200 quoted for 1 h at ₦2,000 | Field page → Match Me Now → step 2 | `computeConsultationQuote` (user app) now mirrors the server: fee + VAT + 2.5% fee, each rounded, + ₦5,000 transport in person; the window shows the fee row and a transport note | PASS 2026-11-14: `consultation-pricing.test` (3 tests) |
| BUG-041 | J-08 | **P1** | An online consultation could be booked and paid for a start time that had already passed (app and server). The past-time check lived only in the in-person curfew check. The expert accepts before the customer picks the date, so on joining they counted as 15+ min late (25% back to the customer, late rate on the rest), or, for a past date, as a no-show (full refund, expert strike) | Book page → online → today, a time 20 min ago → pay. Server: `payWithWallet` / `initializeConsultationPayment` with `preferredDate: "2026-01-10"` | `assertConsultationSlotBookable` refuses a missing or unparseable date/time and any start more than 5 min past, for every session type (card and wallet). The booking page shows the error under Start Time. 2 new tests in `consultations.test` fail on the old code; 203/203 with the fix. **Deploy `initializeConsultationPayment` and `payWithWallet`** | PASS 2026-11-14 (emulator) |
| BUG-042 | J-08 | **P1** | `respondToProviderLateExtension` took the client's answer with no checks: when the expert was on time, any number of times, and after settlement. Accepting then declining gave the client the extra time **and** the 25% refund; each repeated accept pushed `sessionEndsAt` back another 15+ min, which also delays the settlement sweep and the expert's payout indefinitely | Expert joins 20 min late → client calls `respondToProviderLateExtension({acceptExtension: true})` twice, then `false` | Answer only when `providerJoinedLate`, once, before the escrow is settled or refunded. 2 new tests in `consultations.test` fail on the old code; 205/205 with the fix. **Deploy `respondToProviderLateExtension`** | PASS 2026-11-14 (emulator) |
| BUG-043 | J-08 | **P1** | A client could neither approve nor dispute a completed consultation: `updateOrderStatus` applied the service-job photo rule (approval and dispute need photos) before it even read the order, and the consultation page sends no photos. Every approval failed with "Photos required for this operation.", so the expert was paid only when the order auto-approved, and a client with a real complaint had no way to raise it | Consultation completed → order page → Approve Consultation (or Report a problem) | Photo rule kept for service jobs only; a consultation dispute needs a reason (5+ characters) instead. New test in `consultations.test` fails on the old code; 206/206. **Deploy `updateOrderStatus`** | PASS 2026-11-14 (emulator); browser check in J-08 after deploy |
| BUG-044 | J-12 | P3 | An unpublished (draft) product still looked buyable: its page, opened by an old link, offered Add to Cart and Buy Now, and only checkout refused ("…is not available for purchase [400]"). The "You Might Also Like" list on product pages also showed drafts, with working Add to Cart. No money could move: `placeProductOrder` refuses drafts | Seller unpublishes a product → buyer opens its link, or any product in the same category | Product page: "This product isn't available right now", both buttons disabled for anything not `active`/`out_of_stock`; related products filtered to the same statuses as the shop's listings. Checked in the browser (`journey-25`); no new index needed. **Redeploy the user web app** | PASS 2026-11-17 |
| BUG-045 | J-15 | **P1** | The Phase 4 access-control release never reached production. Live Firestore rules are from 2026-11-13 19:34 UTC and live Storage rules from 09:45 UTC, both older than the merged fixes, and `openConversation` (plus `sendPhoneVerificationCode` / `confirmPhoneVerificationCode`) was never deployed. Live today: any signed-in user can read every user's email, phone, location and KYC state (BUG-022); anyone can add entries to a provider's or expert's queue; clients create and join chats (BUG-026/027); SVG uploads accepted (BUG-032); a hard-coded admin uid in both rule sets (BUG-028) | "Chat with Seller" as a new buyer creates `conversations/market_…` from the browser, which the repo rules forbid; Firebase Rules API: live rulesets `bca720f3…` (Firestore) and `18a025b2…` (Storage) differ from the repo; Cloud Functions API: 3 exported functions not deployed | Release in order (see §2 and the PR): grant-admin for every admin, deploy `openConversation`, redeploy the user app (BUG-046), deploy Firestore and Storage rules, rerun the E2E suite; roll back by re-releasing the two saved rulesets | OPEN: needs deploy |
| BUG-046 | J-15 | P1 | `openProviderChat` ("Chat with Seller" on product pages and seller profiles) created the marketplace chat from the browser. It works only under the old rules: with the repo rules every buyer's first message to a seller fails ("Failed to connect to seller") | New buyer → product page → Chat with Seller, with the repo rules deployed | Opens the chat through `openConversation` (server works out the parties and names). User app builds; provider-profile unit tests pass. Browser check after BUG-045's deploy | Fixed, verify after deploy |
| BUG-047 | Regression 2026-11-17 | P2 | Customers saw "INTERNAL [500]" instead of the real reason whenever a card payment was refused before Paystack: "this expert already has a booking that overlaps", the curfew, "that time has already passed" (BUG-041), "not accepted yet". Same for payment verification, where it hid "We received your payment but couldn't confirm the booking… our team will contact you". Cause: plain `Error`s thrown from `onCall` are sent to the client as INTERNAL. Same pattern in course and ticket init/verify, free-ticket claim and check-in | J-20 on production: overlapping slot → "⚠️ INTERNAL [500]"; the function log had the real message | The eight callables throw through `treasuryError` (guards.ts), which keeps the message as a `failed-precondition` callable error. New test fails on the old code; 207/207 payments, 119/119 unit. **Deploy `initializeConsultationPayment`, `verifyConsultationPayment`, `initializeCoursePayment`, `verifyCoursePayment`, `initializeTicketPayment`, `verifyTicketPayment`, `claimFreeTicket`, `validateAndCheckInTicket`** | PASS 2026-11-17 (emulator) |
| BUG-048 | J-19 | P3 | The sign-in, sign-up and forgot-password pages advertise the paused on-demand services: all three customer slides of `AuthVisualShowcase` ("Book certified stylists & barbers straight to your door", catering, "Expert technicians… Real-Time GPS Arrival") and the footer "On-demand services for your home, style & events". It's the first thing a new customer reads, for something they can't book | Signed out → /sign-in | Your decision: show what launches. Four new slides (marketplace with escrow, expert video consultations, courses with certificates, events), using images the app already loads; the three services slides and their footer line return only when the `services` flag is on. `journey-28` steps through every slide, checks each image loads and that nothing mentions services. **Redeploy the user web app** | PASS 2026-11-17 |
| BUG-049 | J-18 | P3 | Every course page logged "Error fetching user enrollment: Missing or insufficient permissions" for a customer not enrolled: the app read `courseEnrollments/{uid}_{courseId}`, and for a doc that doesn't exist the rule (which checks its `userId`) answers "permission denied". The app treated it as not enrolled, so nothing visible broke. Same under the old and new rules | Customer → any course they haven't bought | Look the enrollment up with a query on the student's own `userId` and `courseId`, which the rule can check. User app builds; 155/155 unit tests. **Redeploy the user web app** | PASS 2026-11-17 (crawl clean) |
| BUG-050 | J-18 | P3 | Admin app dates were blank wherever a Firestore Timestamp was passed to `formatDate`/`formatTime` (event Created date, verification Submitted, treasury exceptions and adjustments): `new Date(timestamp)` is invalid, so it logged "Invalid date: _Timestamp" and showed nothing; `formatTime` would throw | Admin → Events → any event | Both helpers accept Timestamps (`toDate()`, `{seconds}`, `{_seconds}`), and `formatTime` no longer throws. Admin crawl: 70 pages, 0 findings. **Redeploy the admin app** | PASS 2026-11-17 |
| BUG-051 | J-18 | P2 | The course wizard could save duplicate lessons and questions with the same id. Its add/edit helpers changed the module and lesson objects shared with the previous React state, and ids were `les_${Date.now()}`: when an updater ran twice (always, in a development build) one click added two copies with one id. Live data: both "Dyeing" courses by provider `Jvk2Wawg…` (one **published**) repeat a lesson id and two in-video question ids; lesson progress and questions are keyed by id | Wizard → Add Lesson once → saved course has 3 lessons, two sharing `les_1794925279483` (reproduced by `journey-11` on the old code) | Helpers copy what they change; ids are `<prefix>_<time>_<random>`. `journey-11` now adds a lesson and an in-video question and checks counts and unique ids: fails on the old code, passes now. **Redeploy the provider app.** Existing "Dyeing" courses need a repair: the provider re-saves, or an admin script gives the repeated lesson/questions new ids (your decision). Repair: `functions/scripts/repair-course-duplicate-ids.cjs` (your decision: script, dry run first). Dry run 2026-11-17: both "Dyeing" courses (lesson 3 and two in-video questions each) and one QA test course; keeps each first copy's id so students' progress and answers stay put. Enrolled: the provider themselves on both (bought before the own-course check) and one student with no progress yet | Fixed; data repair waits for `--apply` |
| BUG-052 | UI-01 | P2 | Provider app on phones: the Products page put the title and its four buttons in one row, so "Add New Product" (and Promoters) sat off the right edge at 360/390 px and the page scrolled sideways, even 154 px on a 768 px tablet; a seller on a phone couldn't see how to add a product. Every provider page also scrolled 9 px sideways at 360 px (header row too wide) | Provider app at 360 px → Marketplace → Products | Buttons wrap; title and buttons side by side only from laptop width; the EazyBuka wordmark next to the logo shows from 380 px. `user.layout` (UI-01) provider pages: 0 findings at all four widths. **Redeploy the provider app** | PASS 2026-11-17 |
| BUG-053 | J-09 | **P1** | In-person late start: the client could never answer. `respondToPhysicalLateExtension` used `order` inside its transaction before the `const order` declared after it, so every call failed with "Cannot access 'order' before initialization": no extension, and the 25% late refund path (start-time settlement needs `extensionAccepted === false`) unreachable. It also had BUG-042's holes (any answer, any number of times, expert on time or not) | Expert starts an in-person session 15+ min late with the doorstep code → client taps either choice → error | Read the order inside the transaction; answer only when `providerArrivedLate`, once, before settlement. 2 new tests in `consultations.test` fail on the old code; 209/209. **Deploy `respondToPhysicalLateExtension`** | PASS 2026-11-17 on production (`journey-31`) |
| BUG-054 | J-09 | **P1** | A client cancelling an in-person session while the expert was on the way paid the expert the wrong transport. `cancelPhysicalConsultationEnRoute` read the transport only from `order.pricing`, which consultation orders don't have, and fell back to 20% of the total capped at ₦2,000: on production (QA order `uDXmZX6y…`, ₦7,200 with ₦5,000 transport) the expert got ₦1,440 and the client ₦5,760 back instead of ₦5,000 / ₦2,200. Only that QA order was ever affected | `journey-30` on production: book in person, expert taps I'm On My Way, client taps Cancel Trip | Use the order's own transport (`consultationCharges`, the shared pricing source); test fixtures can now book with transport. New test fails on the old code (₦2,000 vs ₦5,000); 210/210 payments, 119/119 unit. **Deploy `cancelPhysicalConsultationEnRoute`** | PASS 2026-11-17 on production after deploy: `journey-30` rerun, order `QIQdOykC…` ₦7,200 → expert ₦5,000 transport, customer ₦2,200 back |
| BUG-055 | J-09 | P2 | A refunded consultation kept its hour on the expert's calendar. Only `cancelPaidConsultation` marked the calendar entry cancelled; en-route cancellations, no-show refunds and mutual abandonment (all through `processConsultationAutoResolution`) left it "upcoming", so the double-booking check kept refusing that hour for new clients. Production: 5 refunded bookings still on calendars, only the QA one in the future, so no real expert is blocked now | Rerunning `journey-30` after an en-route cancel: booking an hour later was refused ("overlaps") by the cancelled 17:15 booking | Shared `freeExpertSlot`, called by the paid cancellation and by every refunded resolution. New check in `consultations.test` fails on the old code ("upcoming"); 210/210. **Deploy `cancelPaidConsultation`, `cancelPhysicalConsultationEnRoute`, `resolveConsultationNoShow`, `resolvePhysicalConsultationNoShow`, `autoApproveCompletedOrders`, `syncConsultationCallEvent`, `updateConsultationSessionStatus`** (everything that calls the resolver) | PASS 2026-11-17 (emulator) |
| BUG-056 | J-09 | **P1** | Late in-person settlement paid out more than was paid. When the expert started 15+ min late and the client kept the end time, the client got 25% of the whole charge (transport included) while the expert kept 75% of the fee at the late rate plus the full transport: ₦10,500 booking → ₦2,625 + ₦8,000 = ₦10,625 out of ₦10,500 (₦7,200 production price: ₦1,800 + ₦6,200 = ₦8,000), and none of the VAT kept. Online sessions (no transport) were fine. The customer page also promised 25% of the total, the Cancel Trip dialog showed the old BUG-054 split, and the after-refund messages read a `clientRefund` field orders don't have | Emulator: late in-person start → client keeps end time → expert marks complete | Your decision: 25% of the **session price**, never of the transport; the expert keeps the transport. Server: shared `consultationLateRefund` in all three late-25% paths. Customer page: amounts from the order's own `transportFee` and `refundAmount`. Exact-amount emulator test (₦1,375 / ₦8,000), 2 unit tests; 211/211 payments, 121/121 unit, 155/155 user app. **Deploy `updateConsultationSessionStatus`, `syncConsultationCallEvent`, `autoApproveCompletedOrders` (in the BUG-055 list) and redeploy the user web app** | PASS 2026-11-17 on production after deploy (`journey-31`: ₦550 / ₦6,200 / ₦450 on ₦7,200) |
| BUG-057 | J-09 | **P1** | No in-person consultation could be started. The server's doorstep code is 6 digits (`generateStartOtp`, since September) but the provider app's code box took at most 4 characters, enabled Verify only at exactly 4 and checked for 4 digits (since the 2026-10-24 form validation), and the customer page said "Share this 4-digit code". Every in-person session stalled at the door; only the no-show/abandonment refunds could end it | `journey-31` on production: expert arrives, can't enter the 6-digit code from the customer's screen; the test hung there | Provider app: 6-digit rule, box length, placeholder and button check; customer page and the server's error text say 6-digit. The marketplace delivery PIN really is 4 digits and was left alone. **Redeploy the provider app and the user web app; deploy `updateConsultationSessionStatus`** (error text only) | PASS 2026-11-17 (local apps against production, `journey-31`); **redeploy the provider and user apps** for real users |
| BUG-058 | LED-11 | P2 | The ledger is short by two real October credits, and the alert for one was closed without a fix. Customer `WCe2Jm7…` shows ₦761,245, ledger ₦701,845 (₦59,400): on 2026-10-22, the day after the ledger went live, older code credited a real ₦50,000 Paystack top-up (`topup_7a8c…`, fee ₦850) and a ₦9,400 refund of an abandoned in-person session (`oWt4Gok…`, whose charge did reach escrow) without journals. Reconciliation flagged both the same day: the missing charge was marked resolved by an admin with the note "resolve" and no journal; the wallet drift has been open 26 days (seen 29 times). Separately, wallet `JBaE4c…` (user profile deleted, never opened in the ledger) shows ₦9,271, ledger ₦0. No code writes wallets outside the ledger today | `node functions/scripts/audit-wallet-balances.cjs` (read-only, new) | Proposed ledger_only adjustments (two admins), wallets untouched: (1) Dr paystack_clearing ₦50,000 / Cr user wallet ₦50,000, plus Dr paystack_fees ₦850 / Cr paystack_clearing ₦850, ref `topup_7a8c…`; (2) Dr escrow ₦9,400 / Cr user wallet ₦9,400, ref order `oWt4Gok…`; (3) `JBaE4c…` ₦9,271: your decision (record via opening_balance_equity, or zero it as a write-off). Also: resolving an exception accepts any note, even when nothing was fixed | OPEN: your decision |
| BUG-004 | AC-06 scan | P3 | `checkContactAvailability` (`functions/src/index.ts:7329`) is a signed-out callable that tells anyone whether an email or phone has an account. No app calls it any more. Rate-limited by IP and a client-supplied fingerprint only | call it with a known email | Removed 2026-11-13 (with its rate-limit helper); `access.test` public list updated | PASS |
| BUG-001 | BL-10 | P3 | Lint fails in all three apps (734 errors) | `npm run lint` | | |

Each fix: root cause, files changed, test added. Rerun the failing case, then the regression list below.

**Regression list** (run after every fix batch and before launch): BL-01 to BL-10, PAY-01 to PAY-19, LED-01 to LED-10, WD-01 to WD-10, PR-01 to PR-13, FE-02 to FE-07, `tickets.test`, AC-01 to AC-06, J-02, J-03, J-04, J-13.

---

## 7. Launch configuration checklist

| Item | Status |
|---|---|
| Production Paystack keys are **live**, staging keys are **test**, and neither app has the other's | TODO |
| Live webhook URL points at production `paystackWebhook`; one small real payment shows `processed` in `paystack_events` | TODO |
| `APP_URL`, `ALLOWED_ORIGINS`, `PROVIDER_APP_URL` set to the real domain(s). **If unset, Paystack sends paying customers to `http://127.0.0.1:5173`** | TODO |
| Firebase Auth authorised domains include the new domain; Google sign-in works on it | TODO |
| All secrets set in production (`PAYSTACK_SECRET_KEY`, `STREAM_*`, `EMAIL_PASSWORD`, `TERMII_*`) | TODO |
| `DEMO_MODE = false` | Done (checked 2026-11-13) |
| Rules and indexes deployed from the tested commit | TODO |
| Payout policy limits (`config/payouts`) and promoter settings reviewed | TODO |
| Firestore backups (scheduled export) on | TODO |
| Sentry, function error alerts, `email_failed` alerts reach someone | TODO |
| HTTPS and redirects on the domain; PWA manifests use the domain | TODO |
| Privacy policy and terms published | TODO |
| Seeded / test data removed from production (bad events, wrong product photos from the 26 Oct review) | TODO |

---

## 8. Final release report (fill in at the end)

1. Features audited:
2. Tests run, with pass / fail / blocked / untested counts:
3. Open bugs by severity:
4. Payment results:
5. Promoter results:
6. Security findings:
7. Build and deploy readiness:
8. Unfinished features and what we did:
9. Fixes and regression results:
10. Remaining risks and manual checks:
11. **Recommendation:** GO / CONDITIONAL GO / NO-GO

---

## 9. Results log

| Date | Phase | What ran | Outcome | Next |
|---|---|---|---|---|
| 2026-11-13 | Audit | Codebase audit, this plan | Plan written; ENV-1/ENV-2 block browser and live-payment tests | Baseline (§3), decide on staging |
| 2026-11-13 | Baseline | BL-01 to BL-10, BL-12 | Builds and 249 unit/app tests pass; ledger and rules suites blocked by missing JDK (ENV-6); lint fails (BUG-001) | Install JDK, rerun BL-03/BL-04, then Phase 2 |
| 2026-11-13 | Phase 2/4 (code review) | Callable auth scan (AC-04, AC-06), verify ownership/purpose (PAY-11, PAY-12), price/quantity tampering (PAY-13) | BUG-002 (P0 tickets), BUG-003, BUG-004 found | Emulator jar downloading; then BL-03/BL-04 and a failing test for BUG-002 |
| 2026-11-13 | Phase 2 | `test:ledger` baseline; BUG-002/003 fix with `tickets.test` | 114/114 on main; new test fails 9/11 on old code, 125/125 with the fix. Field-expert gap found, §4.4b added | Commit and PR the fix; `test:rules` (needs Storage emulator); write FE tests |
| 2026-11-13 | Phase 2 (field experts) | `consultations.test` (12 cases): card fulfilment, duplicates, no-show sweeps | 11 pass; VAT-on-payout fails (BUG-005, kept as `todo`). Found and fixed BUG-006 (integration test wiped the wrong project) | Your decision on BUG-005; `test:rules` once the Storage emulator finishes downloading |
| 2026-11-13 | Phase 2 | BUG-005 fixed per your decision (95% of the fee); `test:rules` run | 138/138 payments, 96/96 unit, 51/51 rules | Merge the PR, then FE wallet path, admin no-show callables, course exams (FE-10 to FE-13) |
| 2026-11-13 | Phase 2 (field experts) | Wallet consultation payments (FE-02), no-show claims (FE-05) | BUG-007 (P1) and BUG-008 (P0) found, fixed, tested; 148/148 | Courses: FE-10 to FE-13 |
| 2026-11-13 | Phase 2/4 (courses) | Course rules, exam submission, certificates (FE-12, FE-13) | BUG-010 (P1) fixed with 10 tests; BUG-011 (P3) logged. 154 payments / 55 rules / 96 unit | Expert grading + disputes (FE-13), promoters (§4.4) |
| 2026-11-13 | Phase 2 (field experts, end) | Grading, disputes, revocation (FE-13), cancellations (FE-04), call access (FE-08) | BUG-012 to BUG-019 fixed with tests; BUG-020 needs a policy decision; BUG-017 may already affect production. 167 payments / 58 rules / 96 unit | Promoters (§4.4), then access control (§4.5) |
| 2026-11-13 | Phase 2 (BUG-020) | Paid-consultation cancellation built: rule, callable, buttons in both apps | 172 payments / 104 unit / 58 rules; both apps build | Browser check on staging; card refunds as a follow-up; then promoters (§4.4) |
| 2026-11-13 | Phase 2 (BUG-020 follow-up) | Card refunds for cancelled consultations | 177 payments / 104 unit / 58 rules; both apps build. Real Paystack test-mode refund still needed (ENV-2) | Promoters (§4.4) |
| 2026-11-13 | Phase 3 (promoters) | PR-05, PR-12, PR-13, PR-14/15, PR-17 + code and rules review | No money bugs: commission counted once, withdrawal cap holds under concurrency, expiry works. BUG-021 (P3) fixed. Last-click attribution confirmed. 180 payments / 61 rules / 147 user app | PR-18 (reports vs ledger, manual), then access control (§4.5) |
| 2026-11-13 | Phase 4 (access control) | Rules review, 8 new rules tests, callable sweeps (90 functions signed out, 19 admin-only as a member) | BUG-022 (P1 privacy), BUG-023, BUG-024, BUG-025 fixed; BUG-026 logged. AC-07 and AC-11 need decisions. 184 payments / 69 rules / 147 user app | Security and abuse (§4.6) |
| 2026-11-13 | Phase 4 follow-ups | AC-07 services switch, AC-11 admin claim only, BUG-026 chats on the server | BUG-027 (P1 privacy, chat self-join) found and fixed; BUG-028 fixed. 196 payments / 73 rules / 116 unit / 147 user app; all three apps build | Run grant-admin before deploying; then security and abuse (§4.6) |
| 2026-11-13 | Phase 4 (security and abuse) | SEC-01 to SEC-08: history scan, rate limits, sign-up code guessing, XSS paths, uploads, contact form, App Check | BUG-029 (P1: leaked service-account keys, revoke), BUG-030/031/032 fixed, BUG-004 removed. 199 payments / 74 rules / 116 unit / 151 user app | Revoke keys; then UI/mobile (§4.8) and performance (§4.9), user journeys need staging |
| 2026-11-13 | Phase 0 (environment) | Staging project and app wiring (no tests run on it) | `eazybuka-staging` ready for data and rules; billing, sign-in methods, storage bucket, secrets and functions are your console steps | Finish `docs/qa/staging.md`, then browser journeys (§4.7) |
| 2026-11-13 | Phase 5 (smoke) | Playwright smoke on production: guest marketplace, QA customer (desktop and phone), seller, admin sign-in | 6/6 PASS, screenshots in `e2e/test-results/` | Full journeys J-01 to J-19 |
| 2026-11-13 | Phase 5 (journeys) | J-12, J-13, J-03 end to end on production with a Paystack test card | All PASS after fixing BUG-033 (P0, cart) and BUG-035 (checkout form); BUG-034/036 logged. No platform fee on marketplace orders: business question | J-04 wallet, J-05 courses, J-06 events, J-08 consultations, J-14 withdrawals, J-17 admin |
| 2026-11-13 | Marketplace platform fee | Decision: same 5% as courses and consultations, out of the seller's payout, on the goods after a seller-funded discount, not on shipping | `marketplacePlatformFee`; release and refunds already handled `platformFee`. 199 payments / 119 unit pass; seller form shows the fee | Deploy placeProductOrder (+ release functions for the new wallet wording) and the provider app |
| 2026-11-13 | Phase 5 (journeys) | J-04 wallet, J-06 events (create, approve, buy, check in) on production | All PASS, no new bugs | J-05 courses, J-08/J-09 consultations, J-14 withdrawals, J-17 admin, J-07 event cancel |
| 2026-11-14 | Phase 5 (journeys) | J-08 request, accept, card payment on production after deploying `processPaystackEvent` and `notifyNearbyFieldExperts` | All PASS; BUG-039/040 confirmed fixed. The pay spec now fills the required contact phone | J-08 call and review, J-09, J-14, J-17, J-07 |
| 2026-11-14 | Phase 5 (journeys) | J-08 call, late joiner, settlement, approval, review; J-07 event cancellation | All PASS on production. Found and fixed BUG-041 (past bookings), BUG-042 (late-expert answer repeatable), BUG-043 (consultations couldn't be approved or disputed), shipped in #87. 206 payments / 119 unit | J-12 edit/unpublish, J-01, J-15, J-17; J-09 and J-14 (J-14 on staging only, ENV-3) |
| 2026-11-17 | Phase 5 (journeys) | J-12 edit, stock, unpublish, republish, delete; J-01 guest browsing and cart merge | PASS. BUG-044 (P3, draft products looked buyable) fixed in the user app | J-15, J-17, J-09 |
| 2026-11-17 | Regression after the rules deploy (BUG-045) | Smoke (4 apps/viewports) and journeys 1–21, 25–27 on production, new rules live | All PASS except the consultation chain (J-20/21), waiting for an old test booking to clear. No failure came from the rules. Found BUG-047 (refusals shown as INTERNAL); J-03 test read the webhook too early (fixed) | J-20/21 after 15:00 UTC; deploy BUG-047 |
| 2026-11-17 | Phase 5 (journeys) | J-19 services switched off, user and provider apps | PASS. BUG-048 (P3, sign-in pages advertise services) logged for a copy decision | J-18 crawl, J-17 admin; J-20/21 after 15:00 UTC |
| 2026-11-17 | Phase 5 (journeys) | J-18 crawl of all three apps | PASS after fixing BUG-049 (P3), BUG-050 (P3) and BUG-051 (P2, duplicate lessons in the course wizard; two live courses affected) | Repair the two "Dyeing" courses (decision); J-17; J-20/21 after 15:00 UTC |
| 2026-11-17 | Phase 6 (UI) | UI-01 layouts at 4 widths, user and provider apps | PASS after BUG-052 (P2, sellers couldn't see Add New Product on phones). User app clean at every width | Admin app widths (desktop-only tool, lower priority); UI-02 real devices |
| 2026-11-17 | Regression after the rules deploy (BUG-045), finished | J-18 to J-21 (consultation request, accept, card payment, video call) once the old 15:00 WAT test booking had passed | All PASS. Every journey now passes on the new rules: smoke, J-01, J-03 to J-06, J-08 (call), J-12, J-13, J-15, J-19 | Real two-device call (manual), J-09, J-17, staging for J-14 |
| 2026-11-17 | Phase 5 (journeys) | J-09 in person: en-route cancel on production; late-start answer in the emulator | Found BUG-053 (P1, in-person late answer always crashed) and BUG-054 (P1, wrong transport on en-route cancel), both fixed with tests | Deploy, then rerun `journey-30` and a late-start browser run |
| 2026-11-17 | Phase 5 (J-17 admin / LED-11) | Wallet vs ledger audit on production (new read-only script); reconciliation exceptions reviewed | Books balance; 2 wallets differ: two October credits never journalled (₦59,400) and one orphan wallet (₦9,271). The admin closed one alert without a fix; the other is open 26 days (BUG-058) | Your decision on the repair adjustments; then J-17 admin UI |
| 2026-11-17 | Phase 6 (performance) | PERF-02 bundle sizes for the three apps; PR-18; Treasury overview | PR-18 and Treasury PASS. First visit downloads ~1.1 MB gzipped in the user and provider apps (every page up front); lazy-loading recommended, awaiting decision | Lighthouse (PERF-01) on the key pages |
| 2026-11-17 | Phase 5/6 | J-09 late start on production; PERF-02 lazy loading (user, provider); test:rules | J-09 PASS (BUG-053/056/057 confirmed). Lazy loading halves the first download, all checks pass. Rules 74/74. Note: concurrent Playwright runs must use separate `--output` folders (a default run empties `e2e/test-results`), and app servers must answer on both 127.0.0.1 and ::1 or Playwright starts its own | Push and PR; redeploy user and provider apps; BUG-058 repair by your admins |
| 2026-11-17 | Phase 6 (performance) | PERF-01 page speed on a slow phone profile; Auth start-up fix; Playwright server check | Main content 0.8–1.3 s sooner on most pages; sign-in, dashboard and marketplace under 4 s. Remaining delay is images (decision). Playwright now checks dev servers by port, so it no longer starts duplicates | Image sizes; redeploy user and provider apps |
| 2026-11-17 | Phase 6 (performance) | Product page loading and layout shift | From a product card 0.27 s, returning 1.1 s, CLS 0 everywhere; guest cart, smoke and seller-edit journeys pass | Upload resizing; staging for withdrawals |

**Fee rates, changed 2026-11-13 (your decision):** EazyBuka keeps **5% on marketplace sales** and **15% on field-expert consultations and courses** (experts and course providers get 85%). Everything set earlier at 95% now uses 85%: completion, no-show paths, late cancellation (the expert gets 85% of the forfeited 25%), and course sales. When an expert joins late, EazyBuka's rate on the 75% left is now **20%** (`CONSULTATION_LATE_EXPERT_FEE_RATE`, 5 points above normal, as the old 10% was against 5%), unless `platformCommissionRate` is set in the order's pricing. Orders already paid settle at the new rate too, because the payout is worked out when the money is released. Tests: 119/119 unit, 199/199 payments.


**Note (J-08, decided):** an expert has **1 minute** (`MATCH_WINDOW_MS`) to accept a request before it's marked *no experts available*. This is the stakeholders' decision (confirmed 2026-11-14); keep it.