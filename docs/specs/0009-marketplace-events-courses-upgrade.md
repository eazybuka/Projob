# Marketplace, Events and Courses Upgrade

**Date:** 2026-11-24
**Status:** In progress. Done: Phase 0 (#116), Phase 1 (#117), invite rewards (#118), flash sales (#119), paid boosts (#120), group buying and minimum checkout (#121, #122), order lifecycle (#124), product page redesign (#125), returns window (#127), better search (this PR). Next: Phase 4 (events).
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
| Minimum checkout (2026-11-25) | ₦10,000 on a cart's items total before coupons, credit and delivery; admin-set; team orders exempt. |
| Order lifecycle (2026-11-25) | Sellers have **24h** to accept a paid order, or it is cancelled and refunded. After acceptance a buyer cancels **by request**, approved automatically if the seller doesn't answer in 24h. An order **auto-completes 72h** after the seller marks it delivered. Sellers who miss deadlines get an **admin alert only**, no automatic pause. After 2 failed delivery attempts the buyer is refunded for the items and the **seller keeps the delivery fee**. |
| Returns (2026-11-25) | Window **7 days** (admin-set; 0 = off). An accepted return is refunded **once the item is back**: the seller confirms it arrived, and silence for 7 days refunds anyway; a buyer who doesn't send it in 7 days loses the return and the seller is paid. A seller who doesn't answer a request in **48h** accepts it. **Change of mind allowed**: faults are refunded in full; change of mind refunds the items and the seller keeps the delivery fee. Sellers mark products **not returnable** (and admins whole categories): those return for faults only. After the window, the seller's usual 48h hold counts from delivery, so the money is available at once. |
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

## Phase 2: Marketplace top five, plus checkout and orders (about 3–4 weeks, plus about 4 weeks for items 9–10)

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
8. **Minimum checkout of ₦10,000** (done, stakeholder request 2026-11-25).
   - A cart checkout's **items total** must reach `platform_settings/marketplace.minOrderAmount`. The items total is today's prices with flash-sale prices included, before coupons, EazyBuka credit and delivery, so a coupon never pushes a full cart back under the minimum. The default is ₦10,000 when it isn't set; 0 turns it off.
   - "Team up" orders are exempt: each member buys one product at the team price.
   - `placeProductOrder` enforces it (`src/payments/checkout-minimum.ts`) before anything is charged or reserved. The cart page, cart drawer and checkout show "Add ₦X more" with a progress bar and block checkout until it's met.
   - Admin → Marketplace → Checkout & Delivery → Minimum order. Changes apply within a minute (server cache).
9. **Order lifecycle revamp** (done). See "Order lifecycle" below. As built: the code is in `functions/src/payments/order-rules.ts` (timings and deadline maths), `order-refunds.ts` (`refundUndeliveredOrder`), `order-lifecycle.ts` (the callables, plus `openProductOrderDispute`, `adminExtendOrderDeadline` and `listStuckOrders`) and `order-scheduler.ts` (`advanceProductOrders`, `refreshSellerStats`, `runOrderDeadlineBackfill`). Reminders and soft deadlines share one timer per order (`reminderAt` + `reminderKind`). Sellers set their handling days on the delivery prices page (`users.handlingDays`). Coupon uses are given back only once no other order of the checkout still uses the code. Admins can no longer write `product_orders` from the browser.
10. **Product page redesign** (done). See "Product page" below. As built: the page is split into `apps/user/src/page/marketplace/components/product-page/` (gallery, buy box, delivery strip, seller card, item details, reviews, "You may also like", added-to-cart sheet) with the maths in `src/lib/marketplace/product-page.ts`. Options already had `imageUrl`; the seller app gained the Options section it was missing (name, price, stock, photo picked from the product's photos) and a Specifications table (`products.attributes`). Options show as photo swatches only when every option has a photo, else as chips. "Arrives" dates use the seller's handling days from `publicProfiles` and the quote's ETA. `seller_stats` also carries all-time `itemsSold` and a review-weighted `rating`. "Top seller" and the endless grid use one new index (`categoryId`, `status`, `soldCount` desc).

### Order lifecycle

**The problem today.** A paid order sits in `order_placed` until the seller acts, and nothing makes them. The seller can't decline, the buyer can't cancel, and no scheduler watches marketplace orders, so a seller who ignores an order leaves the buyer's money in escrow indefinitely. The only way out is a dispute. The same happens later in the flow: a dispatched order the buyer never confirms keeps the seller's money held indefinitely. Sellers move orders by writing `deliveryStatus` straight to `product_orders`, so the server can't attach deadlines, refunds or notifications to a step.

**The target**, modelled on Jumia and Temu: every state has an owner and a deadline, and each deadline has an automatic outcome. Money is never stuck waiting on someone who has gone quiet.

| State (`deliveryStatus`) | Who acts | Deadline (admin-set, proposed default) | If nobody acts |
|---|---|---|---|
| `awaiting_team` | Other buyers | Team window (existing) | Refund everyone (existing) |
| `order_placed` (paid) | Seller: accept or decline | `acceptBy` = paid + **24h**; reminders at 12h and 2h left | **Auto-cancel, full refund**, counts as a seller miss |
| `confirmed` (preparing) | Seller: hand to courier | `shipBy` = accepted + seller's handling days (**default 2**, max 5) | At `shipBy`: buyer may cancel at once for a full refund. At `shipBy` + **2 days**: auto-cancel and refund |
| `dispatched` | Courier or seller: deliver | `deliverBy` = dispatched + the shipping quote's max ETA + **2 days** | Buyer gets "Not received?" (opens a dispute with the burden on the seller). Never auto-completes without a delivery claim |
| `delivery_claimed` (new) | Buyer: confirm, PIN or dispute | `autoCompleteAt` = claimed + **72h** | **Auto-complete**, then escrow release (or the Phase 3 return window starts) |
| `ready_for_pickup` (new, pickup orders) | Buyer: collect with PIN | `pickupBy` = ready + **7 days**; reminders at day 3 and day 6 | Admin queue (seller contacted, then cancel and refund) |
| `completed` | (Phase 3 returns window) | Existing | Escrow released |
| `cancelled` | — | — | Has `cancelledBy` (`buyer`, `seller`, `system`, `admin`), `cancelReason` and `refundStatus` |
| `disputed` | Admin | Existing | Existing |

**Use cases it must cover:**

1. **Seller accepts.** `acceptProductOrder` → `confirmed`, sets `shipBy`, tells the buyer "Preparing, ships by {date}".
2. **Seller declines**, with a reason: out of stock, can't deliver to this address, or price error. `declineProductOrder` → `cancelled` with a full refund. "Out of stock" also sets the product's (or option's) stock to 0, so the next buyer doesn't hit the same wall. Counts against the seller's cancellation rate.
3. **Seller never responds.** At `acceptBy` the scheduler auto-cancels and refunds, and the buyer is told "the seller didn't confirm in time; your ₦X is back in your {wallet|card}". The miss is recorded on the seller.
4. **Buyer cancels before the seller accepts.** Instant cancel with a full refund, no questions (Temu and Jumia both allow this).
5. **Buyer cancels after acceptance, before dispatch.** A cancellation request that the seller approves or refuses within 24h. No answer means approved. A refusal is allowed only by marking the order dispatched with tracking.
6. **Seller is late to ship.** Past `shipBy` the buyer sees "Cancel and get a refund" or "Keep waiting". At `shipBy` + 2 days the order auto-cancels.
7. **Delivery happens.** The PIN or the buyer's "I've received it" completes the order (existing). The seller or rider can also tap "Delivered" with a photo, which moves the order to `delivery_claimed`, and 72h of buyer silence completes it. This fixes the escrow-stuck-on-the-seller's-side problem.
8. **Never arrives.** Past `deliverBy` without a delivery claim, the buyer gets "Not received" → dispute. The seller must show proof of delivery or the admin refunds.
9. **Failed delivery attempt** (buyer unreachable). The seller records an attempt with a note. After 2 failed attempts the order is cancelled: the buyer gets the items back in full, and the seller keeps the delivery fee (decided 2026-11-25).
10. **Multi-seller checkout.** Each seller's order runs its own clock. One seller cancelling refunds only that order, delivery fee included. The buyer sees the checkout's orders grouped.
11. **Card checkout never paid.** Existing `cancelUnpaidOrder`. No change.
12. **Team orders.** Their clock starts when the team fills (`order_placed` at release), not when the first member paid.
13. **Admin.** A "Stuck orders" view lists everything past a deadline, with force cancel and refund, force complete, and extend deadline (with a note). Every action goes into the order's `history`.

**Every cancellation refunds through one path.** `refundTeamOrder` becomes `refundUndeliveredOrder(orderId, reason, by)`. It refunds the way the buyer paid (card through Paystack via `marketplace-card-refunds.ts`, wallet to the wallet) and in the same transaction restores stock, option stock, flash-sale units, EazyBuka credit, the coupon's use and the promoter attribution. Today `adminSettleProductOrder`'s refund branch only credits the wallet; it moves onto this path too.

**Server-owned transitions.** New callables: `acceptProductOrder`, `declineProductOrder`, `markOrderDispatched` (takes the `trackingInfo` fields the seller app writes today), `markOrderDeliveryClaimed`, `markReadyForPickup`, `recordFailedDelivery`, `cancelProductOrder` (buyer), `requestOrderCancellation` and `respondToCancellation`. `firestore.rules` stops sellers writing `deliveryStatus`; the buyer's direct dispute write moves to a callable too. Each transition writes `history[]` ({status, at, by, note}), sets the next deadline field and notifies (in-app, push, email queue). `notifyBuyerOnDispatch` folds into `markOrderDispatched`.

**One scheduler.** `advanceProductOrders` runs every 15 min and queries each deadline field (`acceptBy`, `shipBy`, `deliverBy`, `autoCompleteAt`, `pickupBy`, plus the reminder times) with `deliveryStatus ==`. Each needs a composite index. It is idempotent and safe to re-run, like `expireTeamBuys`.

**Seller performance.** `seller_stats/{uid}`: acceptance rate, average time to accept, on-time dispatch rate, and cancellation rate over the last 90 days. The store and product pages show "Usually ships within N days" and the on-time rate. Admin-set thresholds raise an admin alert for sellers who miss too many (decided: alert only, no automatic pause; admins can still suspend a seller by hand).

**What the buyer sees.** A Jumia-style timeline on the order page with the real dates ("Seller confirms by Thu 2pm", "Ships by Sat", "Arrives Mon–Wed"). The current page's `delivered` step that no order reaches is removed. The next deadline is always visible, and the right action button appears at each step (Cancel, Not received, Confirm, Dispute).

**What the seller sees.** An "Action needed" queue sorted by deadline, with a countdown on each order, Accept or Decline buttons, and Mark shipped and Mark delivered.

**Settings:** `platform_settings/orders` holds `acceptHours`, `defaultHandlingDays`, `maxHandlingDays`, `lateShipGraceDays`, `deliveryGraceDays`, `autoCompleteHours`, `pickupDays`, `maxFailedAttempts` and the seller thresholds.

**Rollout.** Deploy the callables and the new seller and buyer UI together with the rules change (all three apps deploy from `main`). A backfill gives open orders deadlines counted from the deploy, not from when they were placed, so nothing auto-cancels the moment it ships.

**Tests.** Unit tests for the deadline maths. Ledger tests for every cancel and refund path (card and wallet; stock, credit, flash and coupon restored; trial balance). Scheduler tests for each deadline. Rules tests that sellers can no longer write `deliveryStatus`.

**Decided (2026-11-25):** 24h to accept; cancellation after acceptance by request, auto-approved after 24h of seller silence; auto-complete 72h after a delivery claim; alert-only for sellers who miss deadlines. After 2 failed delivery attempts the seller keeps the delivery fee and the items are refunded. The timings are defaults in `platform_settings/orders`, so they can be tuned without a release. Item 9 is ready to build.

### Product page

Rebuild `product-details.tsx` around what makes the Temu page convert, keeping EazyBuka's own look (mustard accent, our components) rather than copying Temu's design. Mobile first, since most buyers are on phones.

1. **Gallery:** full-width swipeable images with a "1/6" counter and pinch zoom; desktop keeps thumbnails. Option swatches show that option's image (add `image` to variants).
2. **Price block:** large current price, struck-through regular price, a "-X%" badge, the flash-sale countdown inline (real end time only), and a "₦Y with Team up" line when a team offer is live.
3. **Social proof line:** "1.2K+ sold" (from `soldCount`), stars and review count jumping to the reviews, and "Top seller in {category}" when the product is in that category's top 10 by `soldCount`.
4. **Delivery and guarantee strip:** "Arrives {date range} to {state}" from the shipping quote ETA plus the seller's handling days (lifecycle item 9), the delivery fee or "Free delivery over ₦X", and the EazyBuka Guarantee rows. Free returns only appear once Phase 3 ships. A "refund if it doesn't ship by {date}" promise comes with the lifecycle.
5. **Minimum order hint:** "₦10,000 minimum order"; after Add to cart, a bottom sheet shows the cart's progress to the minimum (`MinOrderNotice`) with "Checkout" or "Keep shopping".
6. **Options:** image swatches for colour, chips for size, sold-out options greyed out, and the price updating per option.
7. **Sticky bottom bar on phones:** Store, Wishlist, Add to cart and Buy now are always visible.
8. **Reviews inline, not in a tab.** Customer photos first as a strip, then filters (With photos, 5★…1★) and the newest reviews, with "See all".
9. **Seller card:** verified badge, rating, items sold, "Usually ships in N days" and on-time rate (lifecycle `seller_stats`), Visit store.
10. **Item details:** a specifications table (new `products.attributes: [{name, value}]`, edited in the seller app), then the description collapsed behind "See more".
11. **Endless "You may also like" grid** below: similar items first, then the category's best sellers (sponsored items labelled), reusing the Phase 1 recommendation rows.

Not copied: fake countdowns, invented "X people viewing" counts, spin-to-win and other pressure tactics. Every number on the page is real.

## Phase 3: Returns and search (about 2–3 weeks)

11. **Returns window** (done). As built: delivery (PIN, the buyer's confirmation or the 72h auto-complete) now moves an order to `delivered` with escrow still held until `returnWindowEndsAt` (`stageOrderDelivered` in `marketplace.ts`). Then `return_requested` → `return_accepted` → `return_shipped` → `returned`, each with one deadline that `advanceProductOrders` runs; the callables are in `functions/src/payments/order-returns.ts` and the rules in `return-rules.ts`. Refunds go through `refundUndeliveredOrder` (new `finalStatus: "returned"` and `restock` options; faulty items aren't restocked). A seller who refuses, or reports a problem with what came back, sends the order to `disputed` for support (`adminSettleProductOrder`), not to `resolveOrderDispute` (that's the services one). "Keep item" or a review of 4★ or more pays the seller early; a lower review keeps the window open so an unhappy buyer can still return it. Order lines keep `returnable` from purchase. Not built: partial returns (some items of an order) and postage paid through EazyBuka.
   - A "Return item" button for N days after `deliveredAt`, with reason and photos (photo-evidence service).
   - The seller accepts, or disputes into `resolveOrderDispute`. An accepted return is refunded from the still-held escrow.
   - Escrow release waits for the window to close (see Decisions). "Keep item" releases it early.
   - The window and who pays return shipping are set in `platform_settings/returns`.
12. **Better search on Firestore** (done). As built: `onProductIndexed` also keeps `stateKey`, `priceBand` (7 bands, edges in `PRICE_BAND_LIMITS`) and `ratingStars` (whole stars, 0 without reviews) on products; the search page queries them with `providerVerified` (equality / `in`, no new composite indexes) and checks every filter exactly after. If the filtered query fails or finds nothing it retries without them, and a typed word that finds nothing retries by its first three letters. Results are ranked by `rankProducts` (all words must match, typo-tolerant, title above brand/tags/seller, then best sellers); sponsored products go first under "Featured", searching or browsing. New filter: "Rated 4★ & up". Run `runIndexBackfill({only: "products"})` after deploying.
   - Server-side filters for verified seller, state, price band and rating.
   - Fuzzy re-ranking of candidates (typo tolerance via edit distance on titles and tags).
   - Boosted listings first.

## Phase 4: Events (about 3 weeks)

13. **Group booking.**
    - Per-ticket attendee names and emails at checkout. Each named attendee gets their own ticket email and QR. The buyer still owns the order.
    - Group pricing on a tier: `groupPrice` for orders of `groupMinQty`+, priced on the server.
14. **Reminders.** A scheduler every 15 min sends 24h and 1h reminders (email queue, in-app, push), with flags so nothing sends twice. Physical events get venue and map. Online events get an access button (Phase 0 callable).
15. **Announcements.** `events/{id}/announcements`. The organiser posts venue or time changes, postponements or notes. Every ticket holder is notified, and the update shows on their ticket page. Editing the date or venue prompts an announcement.
16. **Organiser dashboard.** Revenue, sold and remaining per tier, recent purchases and check-in rate, added to the existing event page.
17. **Ticket tiers.** Sales start and end dates, a minimum per order, no pre-filled price, free tiers kept.
18. **Individual refund requests.** Eligibility comes from the event's `refundPolicy`. The buyer requests, the organiser or admin approves, the refund runs through `startOrderRefund`/`settleOrderRefund`, and the ticket is voided.
19. **Waitlist.** When an event is sold out, buyers can join. When a ticket frees up, the next people are notified with a 2h purchase window.
20. **Promo codes on tickets** via the existing `promo_codes`.

Later: staff check-in accounts, reserved seating, ticket transfers, recurring events, advanced analytics.

## Phase 5: Course affiliates (about 1–1.5 weeks)

21. Promoter campaigns can cover courses: `promo_campaigns.scope: "products" | "courses"` with `courseIds`.
    - `initializeCoursePayment` accepts a promo code or `?ref=` link.
    - Commission follows the marketplace rules: the course creator pays it, it's held for 48h and reversed on refund.
    - Course creators get a Promoters page. Promoters see course campaigns on their dashboard.

## Rules that apply everywhere

- Rewards, coins and referral credit are spendable, never withdrawable.
- Rewards pay on delivery, never on sign-up.
- Sponsored listings are always labelled.
- Every order state has an owner and a deadline with an automatic outcome; buyer money is never left waiting on a silent seller.
- Prices, stock, sale windows and group/team pricing are decided on the server, never trusted from the client.
