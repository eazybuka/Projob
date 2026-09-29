# ADR-0001: Consultation Late-Joiner Security & Ethical Framework

**Status:** Proposed (awaiting stakeholder review)  
**Date:** 2026-09-28  
**Deciders:** Product, Engineering, Operations, Finance  
**Informed:** Support, Providers (field experts), Clients  

---

## Context

### Problem Statement
The EasyBuka consultation booking system lacks clear, enforceable rules for clients who join late. Current behavior:

- System locks out late joiners with a generic error: "This consultation's booked time has passed"
- No distinction between "reasonably late" (5 min due to traffic) and "egregiously late" (90 min, missing most of session)
- Provider can deliver full service to a late joiner but still owes full payment to expert—unfair
- **No audit trail** to enable fair dispute resolution when one party claims mistreatment
- **No payment adjustment** based on actual service delivered (client misses 50% of session, pays 100%)

This creates three problems:

1. **Provider risk:** Expert waits 30 min, gets paid for time not worked
2. **Client risk:** Client locked out by rigid cutoff; no ability to pay for partial session
3. **Platform risk:** Disputes inevitable; no forensic evidence to resolve them fairly

### Why This Matters

Consultations are high-value, 1-to-1 interactions. A single late-join dispute can:
- Trigger chargeback (payment reversal)
- Destroy provider trust in the platform ("I delivered 1 hour, lost ₦30k to no-show")
- Trigger client backlash ("I was locked out for being 20 minutes late; system is unfair")
- Require manual support intervention (costly, slow)

### Desired Outcome

A **transparent, rule-based system** that:
- ✅ Allows reasonable lateness (10–15 min tech delays)
- ✅ Adjusts payment fairly for partial sessions (client joins 50 min into 120-min booking → 50% payment)
- ✅ Protects provider time (no service delivery beyond booked hours)
- ✅ Enables fair disputes (session logs provide forensic evidence)
- ✅ Sets expectations upfront (messaging prevents surprises)

---

## Decision

We adopt the **Security & Ethical Framework for Consultation Late-Joiners** with the following core policies:

### 1. Time Windows (ACCEPTED)

| Window | Duration | Action | Payment |
|--------|----------|--------|---------|
| Early grace | T-10 min to T | ❌ Reject | — |
| Acceptable late | T to T+15 min | ✅ Allow | 100% |
| Late joinable | T+15 min to T+D | ✅ Allow | Pro-rata |
| Grace extension | T+D to T+D+5 min | ✅ Allow* | Provider decides |
| Hard cutoff | T+D+5 min onwards | ❌ Reject | — |

*Pending stakeholder decision on grace extension policy (see Open Questions).

**Reasoning:**
- **Early grace (10 min):** Acknowledges platform latency, notification delays, last-minute calendar checks
- **Acceptable late (15 min):** Real-world tech delays (traffic, network hiccups); expert still delivers full session
- **Late joinable:** Honors "show up and get service" but with fair pricing
- **Grace extension:** Empathetic to both sides (expert can go over, client can catch some overflow)
- **Hard cutoff:** Prevents replay attacks and stale booking abuse

### 2. Payment Settlement (ACCEPTED)

**Formula for late joins (T+15 min to T+D):**
```
minutesRemaining = (sessionEnd - joinTime) / 60
paymentFactor = minutesRemaining / bookedDurationMinutes
settledAmount = originalAmount × paymentFactor
```

**Example:**
- Booked: 2 hours (120 min), ₦30,000
- Client joins at T+50 min
- Minutes remaining: 70 min
- Payment factor: 70 / 120 = 0.583
- Settled amount: ₦30,000 × 0.583 = **₦17,500** (client pays for 70 min of service received)

**Reasoning:**
- Fair to both sides: client pays only for time received, expert compensated for actual delivery
- Transparent: client can calculate impact ("I'm 30 min late → ~75% payment")
- Defends against fraud: no incentive to book, avoid joining early, then "surprise show up" for discounted rate
- Defensible in disputes: session log proves minutes of overlap, settlement is mechanical

### 3. Session Logging (ACCEPTED)

All consultations automatically log:
- Participant join/leave times (stamped on token mint, Stream events)
- Join quality (on_time, acceptable_late, late_joinable, grace_extension)
- Session metrics (duration, overlap, presence)
- Payment settlement (amount, reason, factor)

**Collection:** `consultationSessions/{orderId}` (backend-write only, immutable)

**Reasoning:**
- **Dispute prevention:** Transparent logging deters both sides from false claims
- **Fair resolution:** admin dashboard shows session facts side-by-side with dispute claim
- **Compliance:** audit trail for finance/ops to spot fraud patterns

### 4. Dispute Resolution (ACCEPTED)

Clients/experts can open disputes within 7 days of session end. Admin review:
1. Compares claim to session log facts
2. Applies decision tree (customer_refund / expert_keeps / compromise / escalate)
3. Notifies both parties with reasoning + amount transferred

**Reasoning:**
- **Empowers users:** "Something went wrong?" link prevents frustration → chargeback
- **Reduces support cost:** Most disputes auto-resolvable via session log
- **Escalates edge cases:** Ambiguous disputes go to legal/compliance

### 5. Messaging & Transparency (ACCEPTED)

- **Booking confirmation email:** Timing expectations, late-join policy, link to help
- **Call join page:** Status (on-time, late, expired), payment adjustment %, acknowledgment checkbox
- **Post-session email:** Settlement amount + reason ("You joined 20 min late, received 100 of 120 min → 83% payment")
- **Provider dashboard:** "Client joined 18 min late; payment adjusted to ₦25k (83%)"

**Reasoning:**
- **Prevents surprises:** Messaging in advance, not after settlement
- **Sets expectations:** Client can decide to reschedule if joining late
- **Defends against disputes:** "You agreed to these terms in the email"

---

## Alternatives Considered

### Alternative 1: Status Quo (Rejected)
- Keep rigid "too late → locked out" rule
- **Con:** Unfair to clients with legitimate delays; unfair to providers for partial sessions
- **Con:** No dispute resolution mechanism; every late-join issue → support ticket
- **Con:** No payment adjustment; creates fraud incentive (book, ignore, show up at discount)

### Alternative 2: All-or-Nothing (Rejected)
- Allow joins at any time, full payment owed
- **Con:** Provider waits 2 hours, client shows up 30 seconds before end, still pays full price
- **Con:** Encourages procrastination; unfair to prompt clients
- **Con:** No incentive to show up on time

### Alternative 3: No Late Joins (Rejected)
- Hard reject all joins after booked start time
- **Con:** Disproportionately punishes technical failures (network drop, notification delay)
- **Con:** Defeats purpose of booking system (flexibility)
- **Con:** Client can't pay for partial service even if desperate

### Alternative 4: Pro-Rata Settlement Only (Partially Accepted)
- Adjust payment for any join past on-time window
- **Con:** Too harsh on minor delays (10 min late → 83% payment for 2-hour session)
- **Decision:** Mitigated with 15-min "acceptable late" grace period (threshold before adjustments kick in)

---

## Stakeholder Decisions Required

### Decision 1: Grace Extension Policy (T+D to T+D+5 min)

**Option A (Proposed):** Discretionary  
Allow expert to accept client joins between session end (T+D) and hard cutoff (T+D+5 min).
- **Pros:** Empathetic, catches legitimate lateness; expert can choose (no forced overtime)
- **Cons:** Creates ambiguity; provider may have already left
- **Settlement:** 0% default, or negotiated if expert agrees to overflow

**Option B:** Hard Reject  
No joins allowed after T+D, period.
- **Pros:** Clean, no ambiguity, protects provider time sharply
- **Cons:** Harsh on client who's 2 minutes late; destroys booking value instantly

**Recommendation:** Option A (Discretionary), because:
- Aligns with "empathy for reasonable delays" theme
- Expert controls the decision (no forced service)
- Rare in practice (grace extension only 5 min)
- Improves NPS for clients in genuine distress

**ACTION:** Approve option A, or propose alternative?

---

### Decision 2: After-Session Payment (Rule Set C)

**Option A (Proposed):** Strict (0%)  
Client who joins after session end (T+D to T+D+5 min) pays ₦0.
- **Pros:** Maximum provider protection; no ambiguous partial-payment logic
- **Cons:** Client loses entire ₦30k booking for being 2 minutes late
- **Settlement:** Full refund if client never joined before hard cutoff

**Option B:** Flexible (50%)  
Client who joins after session end can negotiate; default 50% if expert agrees.
- **Pros:** Better client UX; acknowledges "I showed up, albeit late"
- **Cons:** More complex rules; expert might feel pressured to accept late-join work

**Recommendation:** Option A (Strict), because:
- Session time is explicit in booking contract
- Grace extension (5 min) is generous enough
- 0% payment = strong incentive to respect hard cutoff
- Provider protection aligns with "fairness to expert" theme

**ACTION:** Approve option A, or propose alternative?

---

### Decision 3: Dispute Scope

**Question:** Should disputes also cover "I didn't get what was promised" (e.g., expert missed promised topics)?

**Current Scope:** Disputes cover **timing only** (late join, partial session, payment fairness)  
**Out of Scope:** Quality/content disputes (expert didn't cover promised topic)

**Recommendation:** Keep timing-only for v1, add content disputes in v2 (requires review/rating system).

**ACTION:** Approved?

---

### Decision 4: Timezone Display

**Question:** Should system always show Lagos time, or user's local time?

**Option A (Proposed):** Always show both  
"2:00 PM Lagos / 7:00 AM UTC / 3:00 AM NY"
- **Pros:** No confusion; user can see their own time
- **Cons:** Cluttered UI; where to show all three?

**Option B:** Lagos time only  
All user-facing dates/times show "Africa/Lagos" timezone
- **Pros:** Consistent, single source of truth
- **Cons:** Requires client in Nigeria to do mental math if in different zone

**Recommendation:** Option B (Lagos only) for simplicity, but with explicit label "Lagos time" on every timestamp to prevent mistakes.

**ACTION:** Approved?

---

### Decision 5: Retroactive Settlement

**Question:** Should new settlement rules apply to past late-join consultations?

**Recommended:** No  
- **Reasoning:** Too complex to audit retroactively; historical sessions may lack session logs; provider expectations set differently at booking time
- **Alternative:** If high-priority, run one-off analysis on past disputes; use new rules only for new bookings (going forward)

**ACTION:** Approved?

---

## Success Metrics

### Primary Metrics (Tracked Weekly)

| Metric | Target | Threshold |
|--------|--------|-----------|
| **Dispute rate** (disputes / late-join consultations) | < 2% | Alert if > 5% |
| **Provider fairness NPS** (1–5 scale: "Payment was fair") | > 4.0 | Alert if < 3.5 |
| **Client fairness NPS** (1–5 scale: "I felt treated fairly") | > 4.0 | Alert if < 3.5 |
| **Refund rate** (refunds / all consultations) | < 5% | Alert if > 10% |

### Secondary Metrics (Tracked Daily)

| Metric | Target | Why |
|--------|--------|-----|
| **On-time join rate** | > 70% | Indicates messaging effectiveness |
| **Acceptable-late rate** | 15–20% | Expected tech delays |
| **Late-joinable rate** | < 10% | Should be rare after warnings |
| **Expired-join attempts** | < 5% | Users respecting hard cutoff |
| **Settlement calculation errors** | 0% | Data integrity |

### Satisfaction (Monthly Survey)

- Providers: "I trust the platform's payment system" (NPS-style)
- Clients: "The late-join policy is fair" (1–5 agreement scale)

---

## Implementation Plan

### Timeline

| Phase | Duration | Deliverables |
|-------|----------|--------------|
| **Phase 1: Data Model & Core Logic** | Week 1–2 | `consultationSessions` collection, `getStreamVideoToken` refactor, time window helper |
| **Phase 2: Payment Settlement** | Week 2–3 | Settlement calculation, wallet transfer, `settleConsultationOrder` function |
| **Phase 3: Dispute Resolution** | Week 3–4 | `consultationDisputes` collection, admin dashboard, resolution logic |
| **Phase 4: Messaging & UX** | Week 4 | Email templates, call join page, post-session notifications |
| **Phase 5: Testing & QA** | Week 4–5 | Unit tests, E2E tests, manual QA, timezone validation |
| **Phase 6: Documentation & Deploy** | Week 5 | Architecture update, runbook, staged rollout |

### Rollout Strategy

1. **Soft Launch (Staging):** All features active, collect 50+ sessions, validate settlement fairness
2. **Announcement (Email):** Notify users of new policy, link to help articles
3. **Gradual Rollout:**
   - Week 1: Messaging only (show time windows, no changes to gating)
   - Week 2: Enable time-window gating, show settlement in order details
   - Week 3: Enable dispute form, open admin dashboard
   - Week 4+: GA, all features live, monitor metrics

### Risks & Mitigations

| Risk | Probability | Impact | Mitigation |
|------|-------------|--------|-----------|
| **Provider backlash** (feels payment unjust) | Medium | High | Validate settlement math with 10 providers; iterate messaging if NPS < 3.5 |
| **Client confusion** (doesn't understand late-join rules) | Medium | Medium | A/B test email messaging; add in-app onboarding; track "disputes caused by confusion" |
| **System bugs** (settlement calculated incorrectly) | Low | High | Unit tests for all rule sets; manual spot-checks; zero-tolerance for calculation errors |
| **Timezone bugs** (Lagos vs. UTC confusion) | Low | Medium | Test all timezone-sensitive operations; log timestamps in UTC internally; display Lagos always |
| **Disputes overwhelm support** (new form floods team) | Low | Medium | Auto-resolution for clear-cut disputes (log proves fair); escalate ambiguous cases early |

---

## Assumptions

1. **Providers check emails regularly** → Will see settlement explanations timely
2. **Session logs accurately capture join/leave events** → Disputes resolve fairly based on log
3. **Clients read booking confirmation email** → Aware of late-join policy before joining call
4. **Experts can't be forced to accept grace-extension joins** → Reducing after-hours burden
5. **Finance approves pro-rata settlement model** → As fair compensation mechanism

---

## Dependencies

- **Firestore Admin SDK:** Transaction support for `callStartedAt` idempotency
- **Stream Video API:** Join/leave event webhooks (currently planned, not yet live)
- **Email infrastructure:** Transactional email for settlement notices, dispute outcomes
- **Admin dashboard:** New UI for dispute review & resolution
- **Timezone library:** `Africa/Lagos` support in all date/time code

---

## Open Questions for Stakeholder Discussion

1. **Grace extension policy:** Discretionary (Option A) or hard reject (Option B)? → **Decision needed**
2. **After-session payment:** Strict 0% (Option A) or flexible 50% (Option B)? → **Decision needed**
3. **Dispute scope:** Timing only (v1) or include content quality (v2)? → **Decision needed**
4. **Timezone display:** Lagos only (Option B) or multi-timezone (Option A)? → **Decision needed**
5. **Retroactive rules:** Apply to past late-joins, or new bookings only? → **Decision needed**
6. **Admin review SLA:** How quickly should disputes be resolved? (Proposed: 24 hours) → **Decision needed**
7. **Escalation threshold:** What $ amount triggers manual (non-auto) review? (Proposed: > ₦50k) → **Decision needed**

---

## Sign-Off

This decision record proposes the adoption of the **Security & Ethical Framework for Consultation Late-Joiners**. Stakeholders are asked to:

1. Review the full framework (`docs/frameworks/CONSULTATION_LATE_JOINER_FRAMEWORK.md`)
2. Review the technical spec (`docs/specs/0004-consultation-late-joiner-spec.md`)
3. Answer the 7 open questions above
4. Approve or propose modifications
5. Authorize Phase 1 implementation kickoff

---

## Related Documents

- **Full Framework:** [`docs/frameworks/CONSULTATION_LATE_JOINER_FRAMEWORK.md`](../frameworks/CONSULTATION_LATE_JOINER_FRAMEWORK.md)
- **Technical Spec:** [`docs/specs/0004-consultation-late-joiner-spec.md`](../specs/0004-consultation-late-joiner-spec.md)
- **Quick Reference:** [`docs/frameworks/LATE_JOINER_QUICK_REFERENCE.md`](../frameworks/LATE_JOINER_QUICK_REFERENCE.md)
- **Current Code:** `functions/src/index.ts` lines 5616–5632 (`getStreamVideoToken`)
- **Architecture:** `apps/user/context/architecture.md` (status machines, data model, consultation flow)
- **Related Spec 0003:** Order tracking, reviews, live location, dispute foundations

---

**Document Version:** 1.0  
**Last Updated:** 2026-09-28  
**Next Action:** Stakeholder review & decision on open questions  
**Timeline to Approval:** Target end of week (by 2026-10-04)

