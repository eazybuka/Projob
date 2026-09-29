# Late-Joiner Quick Reference

**Framework:** `docs/frameworks/CONSULTATION_LATE_JOINER_FRAMEWORK.md`  
**Technical Spec:** `docs/specs/0004-consultation-late-joiner-spec.md`

---

## Time Windows at a Glance

```
T - 10 min        T               T + 15 min        T + D           T + D + 5 min
    |             |                   |               |                |
[EARLY GRACE] [ACCEPTABLE LATE] [LATE JOINABLE]   [GRACE EXT]     [HARD CUTOFF]
    |             |                   |               |                |
  ❌ No       ✅ Yes, 100%        ✅ Yes, Adj.     ✅ Disc.          ❌ No
```

| Window | When | Token | Payment | Example |
|--------|------|-------|---------|---------|
| **Early** | Before T-10 min | ❌ Reject | — | "Too early" |
| **Acceptable** | T to T+15 min | ✅ Mint | 100% | Client joins at T+5 → full ₦30k |
| **Late** | T+15 to T+D | ✅ Mint | Pro-rata | Client joins at T+50 (90 min remain) → ₦25k (83%) |
| **Grace** | T+D to T+D+5 | ✅ Mint | Provider's call | Expert might accept overflow |
| **Cutoff** | After T+D+5 | ❌ Reject | — | "Session expired" |

---

## Settlement Formula

**For late joins during booked time (T+15 to T+D):**

```
minutesRemaining = (sessionEndTime - joinTime) / 60
totalMinutes = bookedDurationHours * 60

paymentAdjustment = minutesRemaining / totalMinutes
settledAmount = originalAmount * paymentAdjustment
```

**Examples:**

| Scenario | Booked | Join | Remaining | Settlement | Reason |
|----------|--------|------|-----------|-----------|--------|
| On-time | 2h (120m) | T+0 | 120m | 100% | Full service |
| Acceptable late | 2h | T+10 | 110m | 100% | Grace period |
| Late join (mid) | 2h | T+50 | 70m | 58% | Partial service |
| Late join (end) | 2h | T+110 | 10m | 8% | Near end |
| No-show | 2h | Never | 0m | 0% | Refund |

---

## Decision Tree (Token Mint)

```
┌─ User requests token?
│
├─ Participant? (client or expert)
│  └─ No → REJECT: "Not part of this consultation"
│
├─ Can parse booking time?
│  └─ No → ALLOW (fail open, log warning)
│
├─ Before early grace? (now < T - 10 min)
│  └─ Yes → REJECT: "Call starts at 2:00 PM. Join from 1:50 PM."
│
├─ After hard cutoff? (now > T + D + 5 min)
│  └─ Yes → REJECT: "Consultation ended. No late joins allowed."
│
├─ During session? (T ≤ now ≤ T + D + 5 min)
│  ├─ Yes
│  ├─ Determine join quality (on_time / acceptable_late / late_joinable / grace_extension)
│  ├─ Stamp metadata on order (if late)
│  ├─ Record in session log
│  ├─ Set callStartedAt (idempotent)
│  ├─ Mint Stream token
│  └─ ALLOW: Return token + metadata
│
└─ On error → REJECT with friendly message
```

---

## Event Logging & Metrics

**Collection:** `consultationSessions/{orderId}`

**Computed Metrics:**
- `joinQuality`: on_time | acceptable_late | late_joinable | grace_extension
- `actualSessionDurationMinutes`: Time from first join to session end
- `overlapMinutes`: Time both client & expert were on call
- `clientPresenceMinutes`: How long client was on call
- `expertPresenceMinutes`: How long expert was on call

**Settlement Fields:**
- `paymentAdjustmentFactor`: 0.0 to 1.0
- `paymentAdjustmentReason`: on_time | acceptable_late | late_join_pro_rata | no_show_refund | grace_extension_provider_discretion
- `settledAmount`: Final amount (kobo) to transfer to expert

---

## Dispute Flow (Happy Path)

```
1. Client opens dispute
   ↓ Click "Something went wrong?" → Dispute form
   ↓ Describe issue + attach evidence
   ↓
2. System captures session log facts
   ↓ Auto-attached: join times, overlap, presence
   ↓
3. Admin reviews
   ↓ Dashboard: side-by-side claim vs. session log
   ↓
4. Admin decides
   ├─ ✅ Refund: Session log shows expert wasn't there
   ├─ ✅ Keep settled: Pro-rata is fair
   ├─ 🤝 Compromise: Both somewhat at fault
   └─ 🔺 Escalate: Unclear, needs manual review
   ↓
5. Notify both parties
   ↓ Email: Outcome + reasoning + amount transferred
   ↓
6. Dispute closed
   ↓ Status: resolved
```

---

## Messaging Checklist

### Booking Confirmation Email
- [ ] Reiterate booked time (with Lagos timezone)
- [ ] State timing expectations ("Join 1:50–2:15 for full session")
- [ ] Warn about late-join adjustments
- [ ] Link to help article

### Call Join Page
- [ ] Show window status (on-time / late / expired)
- [ ] If late: Show payment adjustment %
- [ ] If very late (>50% through): Require checkbox acknowledgment
- [ ] Provide "Message expert" if grace extension

### Post-Session Email
- [ ] Settlement amount + reason
- [ ] If adjusted: Explain pro-rata calculation
- [ ] Link to session details / dispute form

### Provider Awareness (During Call)
- [ ] "Client joined 18 min late"
- [ ] "Payment settled to ₦25,000 (83%)"

---

## Key Constants

```typescript
const CALL_JOIN_EARLY_GRACE_MIN = 10;          // Minutes before session start
const ACCEPTABLE_LATE_MIN = 15;                // Minutes after start, no adjustment
const GRACE_EXTENSION_MIN = 5;                 // Minutes after session end
const MAX_SESSION_HOURS = 24;                  // Cap for token validity

// Timing for settlement
const SESSION_END_GRACE_MS = 5 * 60 * 1000;   // 5 minutes to join after session end
```

---

## Firestore Collections (New)

### `consultationSessions/{orderId}`
**Purpose:** Immutable event log per consultation  
**Owner:** Backend-write only  
**Fields:** Participants, join/leave times, presence overlap, metrics, payment settlement  
**TTL:** Never (permanent audit trail)

### `consultationDisputes/{disputeId}`
**Purpose:** Dispute lifecycle & resolution  
**Owner:** Client/expert opens, admin resolves  
**Fields:** Claim, session facts, resolution outcome, reasoning  
**TTL:** 30 days after resolution

---

## Testing Checklist

### Time Window Tests (7 cases)
- [ ] Too early (T-15 min) → reject
- [ ] On time (T+0) → allow, full payment
- [ ] Acceptable late (T+10) → allow, full payment
- [ ] Late joinable (T+50 in 2h) → allow, ~58% payment
- [ ] Very late (T+115 in 2h) → allow, ~8% payment
- [ ] Grace extension (T+D+2) → allow with discretion
- [ ] Expired (T+D+10) → reject

### Payment Settlement Tests (5 cases)
- [ ] On-time join → 100% settled
- [ ] Late join with overlap → pro-rata settled
- [ ] No overlap (joined after session end) → 0% settled
- [ ] Client no-show → 0% settled, refund
- [ ] Fragmented presence → overlap-sum settled

### Dispute Tests (3 cases)
- [ ] Valid dispute (expert left early) → refund approved
- [ ] Invalid dispute (log confirms fair settlement) → closed
- [ ] Ambiguous dispute → escalated to admin

### UX Tests (4 cases)
- [ ] Booking email shows timing expectations
- [ ] Call join page shows status + adjustment
- [ ] Late-join checkbox required for very late
- [ ] Post-session email explains settlement

---

## Rollout Timeline

| Week | Phase | Status |
|------|-------|--------|
| 1 | Messaging (show windows) | MVP |
| 2 | Gating (enforce windows) | Token mint checks |
| 3 | Settlement (calculate & apply) | Payment adjustments |
| 4 | Disputes (open & resolve) | Admin dashboard |
| 5 | GA + Monitor | Live for all |

---

## Success Metrics

| Metric | Target | Health Check |
|--------|--------|--------------|
| Dispute rate | < 2% | If higher: messaging unclear |
| Provider NPS (fairness) | > 4/5 | If lower: settlement too harsh |
| Client NPS (fairness) | > 4/5 | If lower: no-show refunds missing |
| Refund rate | < 5% | If higher: fraud or tech issue |
| On-time join rate | > 70% | Behavior improvement |
| Expired-join attempts | < 5% | Users respect boundaries |

---

## Stakeholder Decisions Needed

**1. Grace Extension Policy**
- [ ] **Option A (Discretionary):** Expert can accept joins between T+D and T+D+5 min [PROPOSED]
- [ ] **Option B (Hard Reject):** No joins allowed after T+D

**2. After-Session Payment (Rule Set C)**
- [ ] **Option A (Strict):** 0% payment if joined after T+D [PROPOSED]
- [ ] **Option B (Flexible):** 50% if expert agrees to over-run

**3. Dispute Escalation**
- [ ] **Option A (Admin):** All disputes resolved by platform admin [PROPOSED]
- [ ] **Option B (Legal):** High-value disputes escalated to legal team

**4. Timezone Display**
- [ ] **Option A (Lagos always):** "2:00 PM Lagos / 7:00 AM UK" [PROPOSED]
- [ ] **Option B (User local):** Show time in user's local timezone

---

## Links

- **Full Framework:** `docs/frameworks/CONSULTATION_LATE_JOINER_FRAMEWORK.md`
- **Technical Spec:** `docs/specs/0004-consultation-late-joiner-spec.md`
- **Related Spec 0003:** Order tracking, reviews, disputes
- **Architecture Ref:** `apps/user/context/architecture.md` (status machines, data model)
- **Current Code:** `functions/src/index.ts` lines 5616–5632 (`getStreamVideoToken`)

