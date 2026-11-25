# Marketplace, Events and Courses Upgrade

**Date:** 2026-11-24
**Status:** In progress. Done: Phase 0 (#116), Phase 1 (#117), invite rewards (#118), flash sales (#119), paid boosts (#120), group buying (this PR). Phase 2 complete. Next: Phase 3 (returns window, better search).
**Sources:** "EazyBuka Marketplace Benchmark" (18 Nov 2026) and the event-ticketing review.
**Goal:** Close the gaps against Temu, Jumia, Jiji, Alibaba and Eventbrite that matter most for EazyBuka: bring shoppers back, make our buyer protection visible, give organisers a complete ticketing tool, and let promoters sell courses.

Every money flow reuses what exists: the ledger (`moveMoney`, `postJournal`), payment fulfilment (`registerPurposeHandler`), the 48h earnings hold (`recordEarningsHold`), promoter attribution (`src/promoters/attribution.ts`) and the duplicate-account checks. Each phase ships as its own PR, each with unit, ledger and rules tests.

---

## Decisions (agreed 2026-11-24)

| Question | Decision |
|---|---|
| Group buy team doesn't fill in 24h | Refund every member automatically. We never charge the solo-price difference later. |
| Returns: seller money during the window | **Hold it.** Escrow stays held until the return window closes, so an accepted return never has to claw money back from a seller who has withdrawn it. The window is short (default 7 days, admin-set), and a buyer who taps "Keep item" or leaves a review releases it early. |
| Referral credit, milestones, boost prices | All admin-configurable in `platform_settings`, nothing fixed in code. Placeholder defaults only. |
| Event group booking | Both: named attendees per ticket, and group pricing on a tier. |
| Search | Improve the Firestore search now. Move to Typesense once the catalogue outgrows it; the search code is isolated in `apps/user/src/lib/search/` so it's a swap. |

## What already exists (don't rebuild)

- **Events:** one QR pass per ticket (`eventTickets`, `TKT_{orderId}_{n}`), gate check-in (`validateAndCheckInTicket`, `check-in-guest.tsx`), per-tier stock and `maxPerOrder`, free tickets (`claimFreeTicket`, race-safe), whole-event cancel and refund (`cancelEvent`, `processEventRefunds`), payouts after the event (`settleEventPayouts`), attendee table with CSV export, Google Calendar link, `refundPolicy` field.
- **There is no mandatory ₦5,000 ticket price.** It is only the pre-filled default in `event-creation-context.tsx`.
- **Marketplace:** escrow until delivery, delivery PIN, disputes, KYC'd sellers with `providerVerified` on every product, promoter campaigns/codes/commission, platform promo codes, a "related products" row, word-prefix search on `products.searchTerms`.
- **Referrals:** `users.referralCode` is saved at sign-up and shareable, but nothing pays out.

---

## Phase 0: Event security fixes (done, #116)

1. **The online meeting link is readable by anyone signed in.** `virtualJoinUrl` and `virtualInstructions` sit on `events/{id}`, which any signed-in user can read.
   - New `events/{id}/private/access` holds them. The organiser writes it in the same batch as the event. Organiser and admins read it.
   - Ticket holders get it from a new callable `getEventAccess({eventId})`, which checks they hold a valid or checked-in ticket for the event.
   - `firestore.rules` refuses a new link on the public doc.
   - `runIndexBackfill({only: "eventAccess"})` moves the link off existing events. Until it runs, `getEventAccess` falls back to the old field.
   - The user app's ticket page and its Google Calendar link use `getEventAccess`.
2. **Check-in races.** `validateAndCheckInTicket` reads and then updates the ticket. Two simultaneous scans can both return "Valid". The check and the update move into one transaction. The provider app's offline fallback does the same with a client transaction.

## Phase 1: Marketplace quick wins (done, #117)

1. **Verified-seller badge and filter.** Badge on product cards and a "Verified sellers only" search filter (`providerVerified == true`, already maintained by `syncSellerVerification`).
2. **EazyBuka Guarantee.** One promise (money held until delivery, delivery PIN, disputes, returns once Phase 3 ships) shown as a badge and explainer on product, cart and checkout pages.
3. **Similar, recently viewed, and more from this store** on product pages:
   - **Recently viewed:** device storage, plus `users/{uid}/recentlyViewed` (capped at 30) for signed-in users.
   - **Similar:** same subcategory, then category, then shared tags. Sellable only.
   - **From this store:** same `providerId`.

## Phase 2: Marketplace top five (about 3–4 weeks)

4. **Invite-a-friend rewards with milestones** (done, #118).
   - `referral_rewards/{friendUid}` is created at sign-up from `referralCode`.
   - When the friend's first order is delivered (escrow release), both people get wallet credit. The credit can be spent but not withdrawn, like top-ups. It is paid from `marketingExpense`.
   - Milestone bonuses ("3 friends → ₦X"). A cap per inviter. The promoter duplicate-account checks apply.
   - Settings live in `platform_settings/referrals`.
   - Invite page with a progress bar.
5. **Timed flash sales** (done, #119). Products with options (sizes, colours) can't have a flash sale yet; a product's price is locked while its sale runs; checkout never charges more than the total the buyer saw (`expectedTotal`).
   - `flash_sales/{id}`: product, sale price, `startsAt`/`endsAt`, allocated stock, sold count.
   - `placeProductOrder` applies the sale price only while live and takes sale stock in its transaction.
   - Real countdown and a "% sold" bar. The current `compareAtPrice` row is renamed "Deals".
   - Countdowns are real. The price never goes back up while a sale says it's on.
6. **Paid boosts** (done, #120). Price plus 7.5% VAT; a new boost before the current one ends adds its days after it; sponsored slots rotate hourly; boosted products in a category are fetched separately so a page's own query can't miss them.
   - Sellers buy 7- or 30-day placement from their wallet (`purchaseBoost`, booked through the ledger) into `product_boosts`.
   - A scheduler keeps `products.boostedUntil` up to date.
   - Boosted products rank first in search and category pages, always labelled "Sponsored".
   - Prices are set in `platform_settings/boosts`.
7. **Group buying ("Team up")** (done). One product per team order, no options, no coupons; refunds go back the way the member paid (card through Paystack, wallet to the wallet); open teams are listed on the product page so anyone can join; a member paying by card holds a place until paid or abandoned.
   - The seller sets `teamPrice` and `teamSize` (2–3) per product.
   - The first buyer pays the team price, which opens `group_buys/{id}` with a 24h deadline and a share link carrying their referral code. Others join by paying.
   - Stock is reserved per payment. A full team releases all orders to fulfilment.
   - When the deadline passes unfilled, a scheduler refunds every member.

## Phase 3: Returns and search (about 2–3 weeks)

8. **Returns window.**
   - A "Return item" button for N days after `deliveredAt`, with reason and photos (photo-evidence service).
   - The seller accepts, or disputes into `resolveOrderDispute`. An accepted return is refunded from the still-held escrow.
   - Escrow release waits for the window to close (see Decisions). "Keep item" releases it early.
   - The window and who pays return shipping are set in `platform_settings/returns`.
9. **Better search on Firestore.**
   - Server-side filters for verified seller, state, price band and rating.
   - Fuzzy re-ranking of candidates (typo tolerance via edit distance on titles and tags).
   - Boosted listings first.

## Phase 4: Events (about 3 weeks)

10. **Group booking.**
    - Per-ticket attendee names and emails at checkout. Each named attendee gets their own ticket email and QR. The buyer still owns the order.
    - Group pricing on a tier: `groupPrice` for orders of `groupMinQty`+, priced on the server.
11. **Reminders.** A scheduler every 15 min sends 24h and 1h reminders (email queue, in-app, push), with flags so nothing sends twice. Physical events get venue and map. Online events get an access button (Phase 0 callable).
12. **Announcements.** `events/{id}/announcements`. The organiser posts venue or time changes, postponements or notes. Every ticket holder is notified, and the update shows on their ticket page. Editing the date or venue prompts an announcement.
13. **Organiser dashboard.** Revenue, sold and remaining per tier, recent purchases and check-in rate, added to the existing event page.
14. **Ticket tiers.** Sales start and end dates, a minimum per order, no pre-filled price, free tiers kept.
15. **Individual refund requests.** Eligibility comes from the event's `refundPolicy`. The buyer requests, the organiser or admin approves, the refund runs through `startOrderRefund`/`settleOrderRefund`, and the ticket is voided.
16. **Waitlist.** When an event is sold out, buyers can join. When a ticket frees up, the next people are notified with a 2h purchase window.
17. **Promo codes on tickets** via the existing `promo_codes`.

Later: staff check-in accounts, reserved seating, ticket transfers, recurring events, advanced analytics.

## Phase 5: Course affiliates (about 1–1.5 weeks)

18. Promoter campaigns can cover courses: `promo_campaigns.scope: "products" | "courses"` with `courseIds`.
    - `initializeCoursePayment` accepts a promo code or `?ref=` link.
    - Commission follows the marketplace rules: the course creator pays it, it's held for 48h and reversed on refund.
    - Course creators get a Promoters page. Promoters see course campaigns on their dashboard.

## Rules that apply everywhere

- Rewards, coins and referral credit are spendable, never withdrawable.
- Rewards pay on delivery, never on sign-up.
- Sponsored listings are always labelled.
- Prices, stock, sale windows and group/team pricing are decided on the server, never trusted from the client.
