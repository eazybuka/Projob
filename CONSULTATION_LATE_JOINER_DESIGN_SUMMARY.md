# Consultation Late-Joiner Design Summary

**Date:** 2026-09-28  
**Status:** Design proposal ready for stakeholder review  
**Deliverables:** 4 comprehensive documents + this summary

---

## What Was Delivered

A complete security and ethical framework for handling late-joining consultations in the EazyBuka app. The design addresses three user scenarios and 5 key problem areas with transparent, rule-based solutions.

### Documents (Read in This Order)

1. **ADR-0001** (`docs/decisions/ADR-0001-consultation-late-joiner-framework.md`) — 400 lines
   - **For:** Stakeholders, decision makers
   - **Contains:** Problem statement, 5 core decisions adopted, 7 open questions, success metrics, risk matrix
   - **Time to read:** 20 min

2. **Framework** (`docs/frameworks/CONSULTATION_LATE_JOINER_FRAMEWORK.md`) — 650 lines
   - **For:** Product managers, architects, engineers
   - **Contains:** Full design context, time window state machine, token-minting decision tree, payment settlement rules, dispute resolution workflow, UI messaging, implementation checklist
   - **Time to read:** 45 min

3. **Spec 0004** (`docs/specs/0004-consultation-late-joiner-spec.md`) — 800 lines
   - **For:** Engineers, QA, architects
   - **Contains:** Functional requirements, TypeScript interfaces, Cloud Function pseudocode, React component code, security rules, 40+ test cases, deployment strategy
   - **Time to read:** 60 min (or dip in as needed during implementation)

4. **Quick Reference** (`docs/frameworks/LATE_JOINER_QUICK_REFERENCE.md`) — 350 lines
   - **For:** Everyone, all the time
   - **Contains:** Time windows table, settlement formula, decision tree (condensed), metrics targets, testing checklist
   - **Time to read:** 5 min (keep open while developing)

5. **README** (`docs/frameworks/README.md`) — 200 lines
   - **For:** Navigation, context
   - **Contains:** Document index, how to use each doc, dependencies, constants, quick links

---

## The Design at a Glance

### Problem Solved
Current system locks out late joiners with no distinction between "5 min tech delay" and "90 min no-show." Result: unfair to both providers (could work longer but lose money) and clients (lose entire booking over minor lateness).

### Solution: 5 Core Policies

#### 1. **Time Windows** (5 distinct phases)
| Phase | When | Allow? | Payment | Reason |
|-------|------|--------|---------|--------|
| Early grace | T-10 to T | ❌ | — | Prevent accidental early joins |
| Acceptable late | T to T+15 | ✅ | 100% | Tech delays are reasonable |
| Late joinable | T+15 to T+D | ✅ | Pro-rata | Client gets partial session, pays proportionally |
| Grace extension | T+D to T+D+5 | ✅* | Discretion | Expert can choose to stay 5 min over |
| Hard cutoff | T+D+5+ | ❌ | — | Prevent stale booking replay |

#### 2. **Payment Settlement** (Pro-rata for late joins)
```
Formula: settledAmount = originalAmount × (minutesRemaining / totalMinutes)

Example: 2-hour (₦30k) booking, client joins 50 min into session
→ 70 minutes remain
→ settledAmount = ₦30,000 × (70/120) = ₦17,500 (58%)
→ Client pays for actual time received; expert compensated for actual delivery
```

#### 3. **Session Logging** (Immutable audit trail)
- `consultationSessions/{orderId}` collection captures every session:
  - Join/leave timestamps for all participants
  - Join quality (on_time, acceptable_late, late_joinable, grace_extension)
  - Computed metrics: overlap time, presence duration, actual session length
  - Settlement amount + reason
- Backend-write only; immutable; enables forensic dispute resolution

#### 4. **Dispute Resolution** (Fair, evidence-based)
Client or expert opens dispute → Admin reviews session log facts → Decides outcome (refund, keep settled, compromise, escalate) → Notifies both parties with reasoning.
- Data model: `consultationDisputes/{disputeId}`
- Decision tree ensures fairness (no arbitrary judgments)
- Defends against fraud (session log can't be faked)

#### 5. **Messaging & Transparency** (Prevents surprises)
- Booking email: "Join 1:50–2:15 PM for full session; later joins adjust payment"
- Call join page: Shows status (on-time, late, expired), payment adjustment %
- Post-session: "You joined 20 min late, received 100 of 120 min → 83% payment"
- Provider dashboard: "Client joined 18 min late; payment adjusted to ₦25k"

---

## User Scenarios (How It Works)

### Scenario 1: Client Joins 15 Min Late
- Time: T+15 min (end of acceptable-late window)
- **Token:** ✅ Issued
- **Payment:** 100% (₦30,000)
- **Why:** Within grace period; expert still delivers full session
- **UX:** Green "Ready to join" banner; no warning

### Scenario 2: Client Joins 75 Min Late (in 2-hour booking)
- Time: T+75 min (45 min remaining)
- **Token:** ✅ Issued
- **Payment:** 38% (₦11,500) — proportional to time remaining
- **Why:** Client gets partial service; pays for what they get
- **UX:** Orange warning banner; payment adjustment shown; checkbox required ("I understand payment is ₦11,500")
- **Session log:** Records join quality as "late_joinable", captures payment factor

### Scenario 3: Client Joins at T+D (exactly when session ends)
- Time: T+D (in grace extension)
- **Token:** ✅ Issued with warning
- **Payment:** 0% (provider's discretion, or full refund)
- **Why:** Session officially ended; expert can choose to accept or decline
- **UX:** Orange banner; "Session has ended. Provider may have left. Proceed at your risk."
- **Session log:** Records join quality as "grace_extension"

### Scenario 4: Client Joins 10 Min After Hard Cutoff
- Time: T+D+10 min
- **Token:** ❌ Rejected
- **Payment:** Full refund (if never joined)
- **Why:** Prevent stale booking abuse; hard boundary after 5-min grace
- **UX:** Red error; "Consultation ended at 4:05 PM. No late joins allowed."

---

## Key Design Principles

1. **Transparency:** Every rule visible upfront (email, call page, confirmation)
2. **Fairness:** Settlement reflects actual delivery, not booking intent
3. **Graceful degradation:** System accepts reasonable lateness (5–15 min) but adjusts payment
4. **Auditability:** All events logged for dispute resolution
5. **Provider protection:** No forced delivery beyond booked time; waiting provider still compensated fairly
6. **Client empathy:** Reasonable delays forgiven; harsh penalties only for egregious lateness
7. **No surprises:** All gating messages explain the reason and show the time window

---

## What Gets Built (Implementation)

### Phase 1 (Week 1–2): Data Model & Token Minting
- `consultationSessions` Firestore collection
- `getJoinWindowStatus()` helper function (time window logic)
- Refactor `getStreamVideoToken()` to implement decision tree
- Stamp `lateJoinData` on order if applicable
- Record participant joins in session log

### Phase 2 (Week 2–3): Payment Settlement
- `settleConsultationOrder()` function
- Settlement calculation (4 rules: on-time, late-joinable, no-show, fragmented)
- Wallet payout to provider with settled amount
- Integration with `autoApproveCompletedOrders` scheduler

### Phase 3 (Week 3–4): Dispute Resolution
- `consultationDisputes` Firestore collection
- `openConsultationDispute()` callable (client/expert initiates)
- `resolveConsultationDispute()` callable (admin decides)
- Admin dashboard for dispute review
- Notification emails for outcomes

### Phase 4 (Week 4): Messaging & UX
- Booking confirmation email (timing expectations)
- Call join page updates (status, payment adjustment %, acknowledgment checkbox)
- Provider awareness banners (client joined late, payment adjusted)
- Post-session emails (settlement explanation)
- Help articles on policy

### Phase 5 (Week 4–5): Testing & Validation
- Unit tests: time window logic (7 cases), settlement (5 cases), disputes (3 cases)
- Integration tests: E2E flows (on-time, late, no-show, dispute)
- Performance tests: token mint < 200ms, settlement < 1s
- Manual QA: all messaging in Lagos timezone, admin workflow

### Phase 6 (Week 5): Documentation & Deploy
- Update architecture.md with late-joiner spec
- Deploy to staging (soft launch)
- Gradual rollout to production (messaging → gating → settlement → disputes)
- Monitor metrics (dispute rate, NPS, refund rate)

---

## Key Numbers

| Item | Value | Notes |
|------|-------|-------|
| Early grace | 10 min before start | Time to join early without penalty |
| Acceptable late | 15 min after start | Grace period, no payment adjustment |
| Late-joinable window | Rest of session | After acceptable late, until session end |
| Grace extension | 5 min after session end | Provider can choose to accept |
| Hard cutoff | 5 min after grace | Absolute deadline for token issuance |
| Settlement formula | minutesRemaining / bookedMinutes | Pro-rata for partial sessions |
| Implementation timeline | 5 weeks | Phase 1–6, tested and deployed |
| Expected dispute rate | < 2% | Of all late-join consultations |
| Target provider NPS | > 4/5 | "Payment is fair" scale |

---

## Stakeholder Decisions Needed

ADR-0001 lists **7 open questions** requiring stakeholder approval:

1. **Grace extension policy:** Allow expert to discretionally accept joins in T+D to T+D+5 window? (Proposed: **Yes**)
2. **After-session payment:** 0% strict (Option A) or 50% discretionary (Option B)? (Proposed: **A, strict**)
3. **Dispute scope:** Timing only (v1) or content quality too (v2)? (Proposed: **Timing only for v1**)
4. **Timezone display:** Always Lagos (Option B) or multi-timezone (Option A)? (Proposed: **B, Lagos always**)
5. **Retroactive settlement:** Apply new rules to past late-joins? (Proposed: **No, going forward only**)
6. **Dispute resolution SLA:** How quickly must admin resolve disputes? (Proposed: **24 hours**)
7. **Escalation threshold:** What $ amount requires manual (non-auto) review? (Proposed: **> ₦50,000**)

**Action Required:** Read ADR-0001, decide on each question, authorize Phase 1.

---

## Success Metrics

### Primary (Track Weekly)
- **Dispute rate:** < 2% of late-join consultations (if > 5%: rules unclear)
- **Provider fairness NPS:** > 4/5 "Payment was fair" (if < 3.5: too harsh)
- **Client fairness NPS:** > 4/5 "I was treated fairly" (if < 3.5: too strict)
- **Refund rate:** < 5% of all consultations (if > 10%: possible fraud)

### Secondary (Track Daily)
- **On-time join rate:** > 70% (messaging working)
- **Acceptable-late rate:** 15–20% (expected tech delays)
- **Late-joinable rate:** < 10% (rare after warnings)
- **Expired attempts:** < 5% (users respect boundaries)

---

## Risks & Mitigations

| Risk | Mitigation |
|------|-----------|
| Provider feels payment unjust | Validate math with 10 providers; iterate if NPS < 3.5 |
| Client confusion on rules | A/B test email messaging; in-app onboarding; track "confusion-caused disputes" |
| Settlement bugs (wrong calculation) | Unit tests all rules; manual spot-checks; zero tolerance |
| Timezone bugs (Lagos ≠ UTC confusion) | Test all TZ operations; log UTC internally; display Lagos always |
| Disputes overwhelm support | Auto-resolve clear-cut cases; escalate ambiguous early |

---

## Files Created

```
docs/
├── frameworks/
│   ├── CONSULTATION_LATE_JOINER_FRAMEWORK.md       (650 lines, full design)
│   ├── LATE_JOINER_QUICK_REFERENCE.md             (350 lines, cheat sheet)
│   └── README.md                                   (200 lines, index & navigation)
├── specs/
│   └── 0004-consultation-late-joiner-spec.md      (800 lines, implementation guide)
└── decisions/
    └── ADR-0001-consultation-late-joiner-framework.md (400 lines, decisions & sign-off)

+ This summary file (CONSULTATION_LATE_JOINER_DESIGN_SUMMARY.md)
```

---

## Next Steps

### For Stakeholders
1. **Read ADR-0001** (20 min) — Understand decisions & open questions
2. **Skim Framework** (15 min) — Grasp design context
3. **Answer 7 questions** — Provide direction on each
4. **Authorize Phase 1** — Greenlight implementation
5. **Schedule design review** — Present to engineering team

### For Engineering
1. **Read Quick Reference** (5 min) — Get oriented
2. **Review Spec 0004** (60 min) — Understand requirements & test cases
3. **Implement Phase 1** — Data model + token minting (Week 1–2)
4. **Write tests** — 40+ test cases provided in Spec 0004
5. **Iterate with feedback** — Adjust based on stakeholder decisions

### For Product/Ops
1. **Review Framework** (45 min) — Understand messaging strategy
2. **Coordinate rollout messaging** — Prep providers & clients
3. **Set up monitoring** — Dispute rate, NPS, refund rate dashboard
4. **Plan announcements** — Email, help articles, in-app notifications

---

## Design Philosophy

This framework deliberately **optimizes for fairness over simplicity**. A simpler design would be "no late joins ever" (clean, but unfair to clients with legitimate delays) or "allow any join, full payment" (broken, unfair to providers). Instead, we accept reasonable lateness and adjust payment fairly—transparent, defensible, enforceable via session logs.

The design also **embeds ethics into the system:** time windows and settlement formulas are written as code, not trust. Disputes are resolved by comparing session facts (who joined when, how long they stayed) to claims—no guesswork, no bias.

---

## Questions?

Refer to:
- **ADR-0001** for stakeholder decisions & context
- **Framework** for full design & tradeoffs
- **Spec 0004** for implementation details
- **Quick Reference** for constants & formulas

All documents are in the `docs/` folder; README provides navigation.

---

**Status:** Ready for stakeholder review  
**Timeline:** Awaiting decisions; Phase 1 can start immediately upon approval  
**Owner:** Claude Code (AI); implementation will be carried out by human engineers  
**Date:** 2026-09-28

