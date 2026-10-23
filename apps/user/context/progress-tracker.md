# Progress Tracker — EazyBuka (User App)

Update this file after every completed item. Anyone reading it should immediately know what's
done, what's partial, and what's next. Item numbers mirror [build-plan.md](./build-plan.md) —
keep the two in sync; put the detail there, keep the status here.

**Legend:** ✅ done · 🔨 partial / needs work · ⬜ not started

---

## Current Status

**Phase:** Documentation pass (rewriting `context/` from the old template to match the real app)
**Last completed:** `context/` docs — architecture, build-plan, code-standards, library-docs rewritten
**Next (code):** close the small correctness gaps (see [Immediate next actions](#immediate-next-actions)); then finish **Orders** (item 17 / 17a)

> Snapshot: the two live features (**Services**, **Field Experts**) and the shared
> **Payments/Orders** backend are built and working. Remaining work is polish + the
> not-yet-finalised features. See the per-item notes below.

---

## Progress

### Phase 1 — Foundation
- [x] ✅ 01 App shell & routing — 🔨 fix events route typo `event:id` → `event/:id`
- [x] ✅ 02 Firebase initialisation
- [x] ✅ 03 Auth (email + password) — ⬜ forgot-password wiring
- [x] ✅ 04 Security rules (hardened) — 🔨 reconcile `serviceRequests`/`cart` doc-id assumption; consider `provider-profiles`
- [x] ✅ 05 PWA + FCM — ⬜ iOS install/offline check; ⬜ notification-prefs UI

### Phase 2 — Services
- [x] ✅ 06 Services catalog
- [x] ✅ 07 Service details + cart — 🔨 replace hardcoded 4.9★ with real aggregate
- [x] ✅ 08 Booking form + provider match — dedicated match result page (spec 0001); ✅ `paymentStatus`; ✅ `/profile/settings`; ⬜ promo code
- [x] ✅ 09 Payment summary + checkout — ⬜ apply promo discount
- [x] ✅ 10 Request lifecycle backend — 🔨 flip `DEMO_MODE` to `false` for prod

### Phase 3 — Field Experts
- [x] ✅ 11 Field-expert categories + details
- [x] ✅ 12 Expert matching
- [x] ✅ 13 Book consultation + pay — 🔨 advance `consultationRequests.status` to `confirmed` post-payment (decision needed)
- [ ] 🔨 14 Message expert — UI shell only; messaging approach now **decided** (built in Phase 6, items 23–24)

### Phase 4 — Payments & Orders
- [x] ✅ 15 Paystack integration
- [x] ✅ 16 Verify + create order
- [ ] 🔨 17 Order tracking & status
  - [ ] 🔨 order list + details wired to `orders` via `onSnapshot(trackOrderId)`
  - [ ] ⬜ service order-details: tracking map, approval, ratings/reviews
  - [ ] ⬜ 17a Consultation tracking page (`/order/consultation/:id`) — date-gated **Join Now** + Message/Call; needs `meetingLink` decision (currently a static placeholder)
  - [ ] ⬜ distinct `event` / `course` order variants

### Phase 5 — Not-yet-finalised
- [ ] 🔨 18 Dashboard / Home — UI exists; ⬜ define aggregation
- [ ] ⬜ 19 Events — pages exist; model + booking/payment TBD
- [ ] ⬜ 20 Courses — pages exist; purchase → access flow TBD
- [ ] ⬜ 21 Wallet — read-only `wallets/{uid}`; funding/history/payout TBD
- [ ] ⬜ 22 Settings — profile/location/notification prefs TBD

### Phase 6 — Messaging & Calling
- [ ] ⬜ 23 Chat backend — `chats/{chatId}` (sorted-uid-pair) + `messages` + rules
- [ ] ⬜ 24 Chat UI + `useChat` hook (realtime `onSnapshot`, optimistic send); wires item 14
- [ ] ⬜ 25 Chat notifications — `notifyOnNewMessage` (roll-up `lastMessage`/`unread` + FCM)
- [ ] ⬜ 26 Calling — ZEGOCLOUD `getZegoToken` callable + `@zegocloud/zego-uikit-prebuilt-call` UI
- [ ] ⬜ 27 Call ringing — offline invitation via existing FCM pipeline

---

## Immediate next actions
1. Standardise `paymentStatus` across client + functions (item 08).
2. Fix events route typo and the dangling `/profile/settings` link (items 01, 08).
3. Flip `DEMO_MODE` to `false` before any production run (item 10).
4. Decide + advance consultation status post-payment (item 13).
5. Finish Orders: list/details realtime UI + ratings/reviews, then build 17a (item 17).

---

## Documentation status (`context/`)
- [x] ✅ architecture.md — rewritten to match the real app
- [x] ✅ build-plan.md — rewritten (completion plan, 22 items + 17a)
- [x] ✅ code-standards.md — rewritten for Vite/React/Firebase
- [x] ✅ library-docs.md — rewritten for the real dependency set
- [x] ✅ progress-tracker.md — this file
- [ ] ⬜ project-overview.md — still the old template
- [ ] ⬜ ui-tokens.md — still the old template
- [ ] ⬜ ui-rules.md — still the old template
- [ ] ⬜ ui-registry.md — still the old template

---

## Decisions Made During Build
_Add decisions here as they're made (e.g. how "Join Now" gets its meeting link, whether to keep
`geofirestore`, promo-code rules)._

- **2026-07-24 — Messaging & Calling stack.** In-app comms will use **native Firestore for text
  chat** (realtime + offline + existing FCM; no third-party chat SDK) and **ZEGOCLOUD**
  (`@zegocloud/zego-uikit-prebuilt-call`) for **1-to-1 voice + video** calling (free tier ~10k
  min/month; token minted server-side via `getZegoToken`; ring via FCM). Chose a managed calling
  SDK over DIY WebRTC to avoid owning TURN/quality on Nigerian mobile networks. Tracked as
  Phase 6 (items 23–27). Scope at launch: voice **and** video, 1-to-1.

---

## Notes
_Workarounds, patterns, anything that differs from the context files._

- `geofirestore` is installed but **not** used; provider matching uses a hand-rolled haversine.
- Realtime match/tracking screens rely on `onSnapshot`; the callable `getConsultationMatchStatus`
  is only a fallback.
