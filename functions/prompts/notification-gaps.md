# Notification gaps: promotions, money, events, courses, marketplace

## Why

An audit of every exported Cloud Function found state changes that matter to someone but tell
nobody. The audit followed calls into helpers, injected notifiers (`setPayoutNotifier`,
`setRefundNotifier`) and payment purpose handlers, so things already covered there were left
alone. The promoter programme was the worst: the only notification was "new campaign invite".
Campaigns also never moved to `ended` when `endsAt` passed. The date was only checked when a
buyer applied a code.

## Channels

- **In-app + push** via `sendInAppNotificationAndPush` for everything below.
- **Email** only where it matters outside the app: money leaving or arriving, account status,
  cancellations, and receipts. There are no notification preferences yet, so email stays sparing.
- New in `src/shared/email.ts`: `sendUserEmail(userId, …)` (looks up the user's email, renders the
  branded `buildBaseEmail` shell, which moved here from `index.ts` with `escapeHtml`, and never throws;
  skips quietly without `EMAIL_PASSWORD`), `appOrigin("user" | "provider")` (provider links use
  `PROVIDER_APP_URL`, falling back to the user app's origin as existing provider emails do), and `naira()`.
- Notifications always run after the transaction commits and never fail the action they report.

## Done

### Promotions (`src/promoters/`, messages in `notifications.ts`)

| Event | Where | Who | Email |
|---|---|---|---|
| Paused / resumed / ended by the provider | `upsertPromoCampaign` | active members | ended |
| Terms changed while running (commission, discount, products, min order, end date, budget, per-buyer limit), with what changed | `upsertPromoCampaign` | active members | – |
| End date passed → `ended` (`endedBy: "schedule"`) | new `endExpiredPromoCampaigns` (hourly) | members + provider | members |
| Ends within 24h (once; reset when the end date changes) | same scheduler | members + provider | – |
| Promoter joined an open campaign | `joinPromoCampaign` | provider | – |
| Invite accepted / declined | `respondPromoInvite` | provider | – |
| Removed from a campaign | `removePromoterFromCampaign` | promoter | yes |
| Application approved / turned down / suspended / reinstated (push already existed) | `setPromoterStatus` | promoter | yes |
| Sale made / commission paid / commission reversed | new trigger `onPromoAttributionWritten` on `promo_attributions/{orderId}` | promoter | – |

New index: `promo_campaigns` (`status`, `endsAt`).

### Money

| Event | Where | Who | Email |
|---|---|---|---|
| Withdrawal requested (waiting for review / on its way) | `requestWithdrawal` | requester | yes |
| Withdrawal declined | `rejectWithdrawal` | requester | yes |
| Withdrawal paid manually by an admin | `approveWithdrawal` (manual) | requester | yes |
| Paid / failed / returned by the bank (push already existed) | payout notifier in `index.ts` | requester | yes |
| Earnings cleared the 48h hold (one notice per provider per run) | `releaseDueHolds` | provider | – |
| Ticket sales settled (one per event) | `settleEndedEvents` | organiser | – |

### Events, courses, marketplace, consultations

| Event | Where | Who | Email |
|---|---|---|---|
| Tickets issued (card or free), with ticket codes | `fulfillTicketPayment`, `claimFreeTicket` | buyer; organiser | buyer |
| Event cancelled (push already existed) | refund notifier in `index.ts` | ticket holders | yes |
| Enrolled in a course (card or wallet) | `fulfillCoursePayment`, `payWithWallet` | student; instructor | student |
| Exam with written answers submitted | `submitCourseExam` | instructor | – |
| Exam graded | `gradeStudentCourseExam` | student | – |
| Checkout paid (wallet now also tells sellers) | `placeProductOrder`, `fulfillMarketplacePayment` | buyer; sellers | buyer |
| Delivered via PIN | `verifyProductDeliveryPin` | buyer; seller | – |
| Support released / refunded an order | `adminSettleProductOrder` | buyer; seller | refund: buyer |
| New product review | `submitProductReview` | seller | – |
| Client cancelled an accepted request before paying | `cancelConsultationRequest` | expert | – |

`EMAIL_PASSWORD` is now bound on every function that can reach a new email: the callables above,
`processPaystackEvent`, `reconcilePayouts`, `processEventRefundsJob`, `cancelEvent` and the new scheduler.

## Checked and left alone

- Consultation no-shows, en-route cancellations, auto-resolution: already notify through helpers.
- Late-arrival extension answer: the expert's call screen shows it live; a push mid-call is noise.
- Course dispute rebuttal: goes to the admin queue; the admin's decision already notifies both sides.

## Out of scope

- Notification preferences / unsubscribe (needed before emails grow further).
- Admin alerts for new promoter applications.
- Campaign budget exhausted (budget isn't a campaign state yet).

## Verification

- `npm run build` passes; `npm run lint` has no new errors (75 vs 76 on main).
- `npm run test:unit`: 64 pass, including new `test/promo-notifications.test.ts`.
- `npm run test:ledger` (emulator) still to run: it needs the Firebase CLI and a Java runtime.
- Deploy: `npm run deploy` (new function `endExpiredPromoCampaigns` and trigger
  `onPromoAttributionWritten`) and `firebase deploy --only firestore:indexes`. Optionally set
  `PROVIDER_APP_URL` in the functions env.
