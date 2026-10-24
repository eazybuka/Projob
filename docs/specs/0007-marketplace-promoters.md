# Marketplace Promoters (Affiliate Codes)

**Date:** 2026-10-23
**Status:** Built (all build steps done on 2026-10-24, see §6 for what's left out)
**Goal:** Providers can hire outside people ("promoters") to sell their products. Each promoter gets a promo code and a share link, and earns a commission on every delivered order that uses them. A promoter doesn't have to be a customer or a provider.

---

## 1. What exists today (and what it lacks)

| Area | Today | Gap |
|---|---|---|
| Codes | `promo_codes/{CODE}` (kind `platform`), read by `loadPromoCode` in `functions/src/payments/promo-codes.ts`. Admins manage them in Marketplace > Coupons; checkout previews a code with `validatePromoCode`. A code can be limited to one seller (`providerId`) and some products (`productIds`), and then only discounts those items. | No promoter codes, owner or commission yet. Platform codes still come out of the seller's payout, not EazyBuka's (see "Who pays"). |
| Old coupons | `marketplace_coupons` is still read when a code has no `promo_codes` document. The built-in WELCOME10 / SAVE1000 / EAZYBUKA5 are gone from code; `functions/scripts/migrate-legacy-coupons.cjs` copies everything into `promo_codes`. | Retire the old collection (and its public read rule) once migrated. |
| Coupon security | Only admins write `promo_codes` and `marketplace_coupons` (rules tests cover it). Buyers can't read `promo_codes`. | Done. |
| Referrals | `referralCode` is stored at signup (`createUserCollections` in `index.ts`) | Nothing reads it and nothing pays out. |
| Roles | `users.role` is locked to `'client'` on create; providers have their own app | No role for someone who is neither. |
| Payouts | Escrow is released to the seller in `stageProductEscrowRelease`, then held for 48h (`recordEarningsHold`) | No third party gets a share. Withdrawing to a bank is provider-only (`withdrawal-callables.ts`). |

---

## 2. Concepts

- **Promoter**: anyone with an EazyBuka login who has a `promoters/{uid}` profile. Being a promoter is an add-on to the account, not a `role` value, so a customer or provider can also promote, and a promoter-only person never sees the customer or provider apps.
- **Campaign**: a provider's offer, e.g. "10% commission on these products, buyers get 5% off, until 31 Dec".
- **Promo code**: one per promoter per campaign, e.g. `TOLU-AMAKA`. The share link is the same code in a URL: `https://<user app>/marketplace?ref=TOLU-AMAKA`.
- **Attribution**: the code a buyer typed or arrived with is saved on each seller order it applies to.
- **Commission**: paid only when the order's escrow is released (the order is delivered), held for the same 48h as seller earnings, and cancelled if the order is refunded.

### Who pays

| Money | Paid by | Why |
|---|---|---|
| Buyer discount on a promoter code | The provider who runs the campaign | It's their sale, so it comes out of their payout |
| Promoter commission | The provider | Same reason. Worked out on the order subtotal **after** the discount, never on shipping |
| Platform-wide coupons (the old fallback codes) | EazyBuka (`PLATFORM_ACCOUNTS`, a new `marketingExpense` account) | Platform marketing |

The order invariant is unchanged: payout to the provider = what the buyer paid − platform fee − commission. Payout can never go below zero. Campaign limits enforce this (see §5).

---

## 3. Data model (all in Firestore, nothing in code)

### `promoters/{uid}`
```ts
{
  uid: string;
  displayName: string;
  phone: string; email: string;
  status: "pending" | "active" | "suspended";   // admin approves, like provider verification
  handle: string;                               // unique, used as the code prefix, e.g. "TOLU"
  socials?: { platform: string; url: string }[];
  payout: { bankCode: string; accountNumber: string; accountName: string; verified: boolean } | null;
  stats: { clicks: number; orders: number; deliveredOrders: number; earned: number; pending: number };
  createdAt, updatedAt
}
```

### `promo_campaigns/{campaignId}` (written by the provider through a callable)
```ts
{
  providerId: string;
  title: string;
  productScope: { type: "all" } | { type: "products"; productIds: string[] };
  buyerDiscount: { type: "percentage" | "fixed" | "none"; value: number; maxAmount?: number };
  commission:    { type: "percentage" | "fixed"; value: number; maxAmount?: number };
  minOrderAmount?: number;
  joinMode: "open" | "invite_only";             // open = any active promoter can join from the board
  startsAt, endsAt?: Timestamp;
  budgetCap?: number;                           // stop paying commission after ₦X in total
  afterBudget: "reject" | "discount_only";      // once the cap is reached: refuse the code, or keep the discount without commission
  status: "draft" | "active" | "paused" | "ended";
  stats: { orders, revenue, commissionPaid, commissionPending };
}
```

### `promo_codes/{CODE}` (the document ID is the upper-case code, so codes are unique)
```ts
{
  code: string;
  kind: "promoter" | "platform";                // platform = the old WELCOME10-type coupons
  campaignId?: string; providerId?: string; promoterId?: string;
  // platform codes keep the current coupon fields:
  discountType?, discountValue?, minOrderAmount?, maxDiscountAmount?, validUntil?,
  usageLimit?: number; perBuyerLimit?: number; usedCount: number;
  isActive: boolean;
}
```
`marketplace_coupons` is migrated into `promo_codes` with `kind: "platform"`. During rollout the old collection is still read as a fallback.

### `promo_invites/{campaignId}_{promoterId}`
`{ campaignId, providerId, providerName, promoterId, promoterHandle, campaignTitle, commission, buyerDiscount, status: "pending"|"accepted"|"declined" }`. The provider finds the promoter by handle, email or phone; only approved promoters can be invited (no invites to people who haven't signed up yet). The terms are copied in because a promoter can't read an invite-only campaign.

### `promo_campaigns/{id}/members/{promoterId}`
`{ promoterId, handle, displayName, code, status: "active"|"removed", joinedVia: "open"|"invite", stats }`. One per promoter per campaign. A removed promoter's code is switched off and they can't rejoin that campaign. Codes are `HANDLE-SUFFIX`, the suffix being the first word of the provider's name (`TOLU-AMAKA`), with a number added if taken (`TOLU-AMAKA2`).

### `promo_attributions/{orderId}` (backend writes only)
`{ orderId, checkoutId, code, campaignId, promoterId, providerId, buyerId, eligibleSubtotal, discountAmount, commissionAmount, status: "awaiting_payment"|"pending"|"held"|"paid"|"reversed", journalIds }`. `awaiting_payment` is a card checkout not paid yet; it counts for nothing. Only paid orders count towards the campaign's totals and budget (`stats.commissionPending` + `stats.commissionPaid`), so abandoned card checkouts never use up a budget. The budget is checked when the order is placed, so card orders paid at the same moment can take it slightly over.

### On `product_orders` (new fields)
`promoterId`, `campaignId`, `commissionAmount`, `promoEligibleSubtotal`, `discountFundedBy` (`"platform"` | `"provider"`), with the code in the existing `couponCode` and the discount in `discountAmount`. On release: `payoutAmount`, `commissionPaidOut`.

### Settings
`platform_settings/promoters`: `{ maxCommissionPercent: 30, holdHours: 48, minWithdrawal: 1000, attributionWindowDays: 7, autoApprovePromoters: false }`. Admin edits it. Every limit lives here, not in code.

---

## 4. Flows

### 4.1 Becoming a promoter (no customer or provider account needed)
1. On a "Become a promoter" page (`/promote/join` in the user app) they sign up with phone OTP or Google, the same signup the user app has now. This creates the normal account in the background, but a promoter-only person never has to shop.
2. The callable `registerPromoter` creates `promoters/{uid}` with status `pending`.
3. An admin approves the promoter by hand (`autoApprovePromoters: false`).
4. The promoter adds bank details, which are checked with Paystack Resolve Account, just like provider withdrawals.

**Where promoters log in (decided):** a **Promote** section inside the user app (`/promote/*`): dashboard, campaigns, codes, earnings, withdraw. Signing in through `/promote` and having an active promoter profile opens the promoter dashboard instead of the marketplace home. Customers who also promote switch between the two from the menu. That means one app to build and deploy, and promoters log in the way everyone already does. If the section gets large enough later, it can be split into its own app, because it only talks to the backend through callables.

### 4.2 Provider sets up a campaign (provider app → Marketplace → Promoters)
- Create, edit, pause or end a campaign (callable `upsertPromoCampaign`, which checks the limits in §5).
- Invite a promoter by handle, email or phone, or set the campaign to `open` so promoters can join from a campaign board.
- View each promoter's results: clicks, orders, revenue, commission owed and commission paid.

### 4.3 Promoter joins and shares
- Accept an invite or join an open campaign → callable `joinPromoCampaign` → creates `promo_codes/{HANDLE-SUFFIX}`.
- Copy the code or the share link. Clicks are counted through a callable `trackPromoClick` (rate-limited, with no buyer data stored).

### 4.4 Buyer checks out
- The `?ref=` link stores the code in `localStorage` for `attributionWindowDays`, and the checkout pre-fills it. The buyer can always remove it or type another one.
- `placeProductOrder` (server-side, as today):
  1. Looks up `promo_codes/{code}`. If `kind:"promoter"`, the campaign must be active, within its dates, under budget, and **not owned by the buyer or the promoter themselves**.
  2. Applies the discount **only to that provider's order, and only to products in scope**. Other sellers in the cart are untouched (unlike the current split).
  3. Calculates `commissionAmount` on the eligible subtotal after the discount and caps it with `maxAmount`.
  4. Writes the promo fields on that order, and a `promo_attributions` doc with status `pending`.
- One code per checkout, as today.

### 4.5 Money
- **On delivery** (`stageProductEscrowRelease`): split the escrow into platform fee + **promoter pending** + provider pending, all in one journal. Then call `recordEarningsHold` for the promoter as well. Attribution → `held`.
- **When the hold ends**: the existing hold-release job moves it to the promoter's withdrawable balance. Attribution → `paid`.
- **On refund** (`adminSettleProductOrder` refund) before release: nothing was paid, so the attribution → `reversed`. A refund after release follows the existing adjustments flow (`adjustments.ts`) and claws back the commission.
- **Withdrawal**: `requestWithdrawal` allows providers, and promoters with `promoters/{uid}.status == "active"`. A promoter who isn't a provider can withdraw only the commission they've earned (`stats.earned` minus their withdrawals that weren't rejected or failed), so card top-ups can't be cashed out through the wallet. The bank checks are the same as for providers.
- Ledger: add a `promoterPendingAccount(uid)` / `promoterAvailableAccount(uid)` pair alongside the provider accounts in `ledger/`. Reconciliation (`reconciliation.ts`) needs to know about them.

### 4.6 Admin (admin app)
- Approve or suspend promoters, see every campaign, turn off a code, edit `platform_settings/promoters`.
- Manage platform codes (replacing the hardcoded fallback list).
- Report: commission owed, held, paid and reversed, by provider and by promoter.

---

## 5. Rules and limits (checked on the server)

- commission % ≤ `maxCommissionPercent`, and buyer discount % + commission % ≤ 90%, so the provider always gets something.
- On the cheapest in-scope product (or variant), the buyer discount plus the commission (worked out after the discount) must stay within 90% of its price. This covers fixed and mixed amounts.
- Self-referral is blocked: buyer ≠ promoter, buyer ≠ provider, promoter ≠ provider.
- The `budgetCap` check runs inside the order transaction. When the cap is reached, the code still gives the discount only if the provider chose that; otherwise the code is rejected.
- Per-buyer limit on each code (optional), counted from `promo_attributions`.
- Firestore rules: `promo_codes`, `promo_attributions` and campaign `stats` are **backend-write only**. Providers read their own campaigns and promoters read their own codes and attributions. Public reads only through a callable `validatePromoCode`, which returns the discount preview without exposing commission details.

---

## 6. Build order

1. ~~**Security fix (ship now):** lock `marketplace_coupons` writes to admins, plus a rules test.~~ Done on 2026-10-23.
2. ~~`promo_codes` collection and migration script for the platform coupons; remove `FALLBACK_MARKETPLACE_COUPONS`; per-seller discount scoping in `placeProductOrder`.~~ Done on 2026-10-24. Not in this step: platform-funded discounts (`marketingExpense`) and `usageLimit`/`perBuyerLimit`, which come with the ledger work in step 5.
3. ~~Promoter profile, `registerPromoter`, admin approval.~~ Done on 2026-10-24 (`functions/src/promoters/profiles.ts`; handles reserved in `promoter_handles/{HANDLE}`; `setPromoterStatus` approves, turns down, suspends or reinstates with a reason; admin Marketplace > Promoters; user app `/promote/join`). Bank details come with withdrawals in step 6.
4. ~~Campaigns and codes in the provider app; `joinPromoCampaign`.~~ Done on 2026-10-24 (`functions/src/promoters/campaigns.ts`: `upsertPromoCampaign`, `invitePromoter`, `respondPromoInvite`, `joinPromoCampaign`, `removePromoterFromCampaign`; provider app Marketplace > Promoters). The promoter side of invites and joining is in the user app in step 6.
5. ~~Attribution at checkout, then the ledger split on release, the hold, and reversals (with `test:ledger` coverage).~~ Done on 2026-10-24 (`functions/src/promoters/attribution.ts`; `promoter:{uid}:pending` and `platform:marketing_expense` ledger accounts; promoter holds in `earning_holds` with `holderType: "promoter"`; platform codes now funded by EazyBuka). Not done: clawing back commission after release (there is no refund flow for delivered product orders yet; admins use ledger adjustments), and `usageLimit` / `perBuyerLimit`.
6. ~~The user app's `/promote` section and the withdrawal change.~~ Done on 2026-10-24 (`apps/user/src/page/promote/`: apply/status, then a dashboard with overview, codes and share links, invites, open campaigns, earnings and withdraw; `?ref=` links remembered 7 days in `src/lib/promo-ref.ts` and applied at checkout; a member can read the campaigns they're in). The open campaign board from step 7 is included, as "Find campaigns".
7. ~~Click tracking, the open campaign board, and reports.~~ Done on 2026-10-24: `trackPromoClick` (anyone, rate-limited per account or IP, no buyer data, once per browser from the app), clicks/orders/sales/commission per campaign and per promoter in the provider app, and the admin Marketplace > Commission report (owed/held/paid/reversed overall, by provider and by promoter; end any campaign; switch off any code; edit `maxCommissionPercent` and `autoApprovePromoters`). The board was built in step 6.

**Follow-ups, done on 2026-10-24:**
- `holdHours` (promoter holds; seller earnings stay at 48h), `minWithdrawal` (promoters) and `attributionWindowDays` (user app) come from `platform_settings/promoters`, edited in admin Marketplace > Commission. Out-of-range values fall back to the defaults. Signed-in users can read the document.
- `adminRefundDeliveredProductOrder` refunds a delivered order in full to the buyer's wallet. It takes the seller's payout and the promoter's commission back from their holds (which are cancelled) or, once paid out, from their wallets. It takes the platform fee back from commission revenue and returns any platform top-up to marketing expense. If a wallet no longer has its share, nothing moves and the admin settles that order with a ledger adjustment.
- `usageLimit` (paid checkouts, counted on `promo_codes.usedCount`, enforced in the checkout transaction; refunds don't give a use back) and `perBuyerLimit` (paid, unrefunded checkouts). Platform codes set both in admin Coupons. Campaigns set `perBuyerLimit` in the provider app, and it covers every promoter's code in the campaign.
- Promoter withdrawals re-check the earned-commission limit inside the withdrawal transaction, reading the promoter's profile first so simultaneous requests take turns. This runs after the Paystack bank check, so it isn't covered by the emulator tests.

## 7. Tests

- Ledger: release with commission balances to zero; refund before release pays no commission; a clawback after release.
- Rules: nobody but the backend writes codes or attributions; promoters can't read other promoters' data.
- Checkout: a code only discounts its own seller's in-scope items; self-referral is rejected; an expired campaign is rejected.

## 8. Decisions

Decided on 2026-10-23:

1. **Promoter portal:** a section inside the user app (`/promote/*`), not a separate app.
2. **Commission:** paid entirely by the provider, out of their payout. EazyBuka doesn't add any.
3. **Promoter approval:** an admin approves each one by hand at launch.

Decided on 2026-10-24:

4. **Providers as promoters:** yes. A provider can become a promoter and earn commission on other providers' products, but never on their own (promoter ≠ provider, §5).
