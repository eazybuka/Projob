# Framework & Specification Documents

This folder contains architectural frameworks, specifications, and decision records that guide development on the EazyBuka platform.

---

## Current Documents

### 1. **Consultation Late-Joiner Security & Ethical Framework**
📄 [`CONSULTATION_LATE_JOINER_FRAMEWORK.md`](./CONSULTATION_LATE_JOINER_FRAMEWORK.md)

**Purpose:** Comprehensive design for handling late-joining consultations fairly and securely.

**Covers:**
- Time window definitions (early grace, acceptable late, late-joinable, grace extension, hard cutoff)
- Token-minting decision tree
- In-call event logging spec (`consultationSessions` collection)
- Payment settlement rules (on-time 100%, late pro-rata, after-session 0%, no-show refund)
- Dispute resolution data model and workflow
- UI messaging recommendations for all touchpoints
- Implementation checklist (6 phases, 5 weeks)

**Audience:** Product managers, architects, engineers, QA  
**Status:** Proposal (awaiting stakeholder decision)  
**Length:** ~650 lines

**Key Sections:**
- Executive summary (problem & solution at a glance)
- Design principles (transparency, fairness, graceful degradation)
- Time window state machine with diagram
- Token-minting decision tree (token issuance logic)
- Payment settlement rules with worked examples
- Dispute resolution decision tree (admin workflow)
- UI messaging checklist (email, call page, post-session)
- Implementation roadmap

---

### 2. **Technical Specification: Consultation Late-Joiner (Spec 0004)**
📄 [`../specs/0004-consultation-late-joiner-spec.md`](../specs/0004-consultation-late-joiner-spec.md)

**Purpose:** Implementation-ready technical specification with code signatures, pseudocode, and test cases.

**Covers:**
- Functional requirements (FR1–FR5): time gating, logging, settlement, disputes, messaging
- Non-functional requirements (performance, consistency, auditability, fairness)
- Data model changes (`consultationSessions`, `consultationDisputes`, order modifications)
- Backend function signatures (`getStreamVideoToken`, `getJoinWindowStatus`, `settleConsultationOrder`, `openConsultationDispute`, `resolveConsultationDispute`)
- Client-side component updates (`consultation-call.tsx`, late-join banners)
- Firestore security rules (backend-write collections)
- Testing strategy (unit, integration, performance, observability)
- Deployment checklist and rollout plan

**Audience:** Software engineers, backend architects, QA engineers  
**Status:** Proposal (implementation guide)  
**Length:** ~800 lines

**Key Sections:**
- Requirements summary table
- Decision trees (time windows, token minting, settlement)
- TypeScript interfaces for session logs and disputes
- Cloud Function pseudocode (with error handling, transactions)
- React component code samples
- Firestore security rules
- Test case matrix (40+ test scenarios)
- Performance targets & SLOs
- Deployment strategy (pre-checks, gradual rollout)

---

### 3. **Decision Record: ADR-0001**
📄 [`../decisions/ADR-0001-consultation-late-joiner-framework.md`](../decisions/ADR-0001-consultation-late-joiner-framework.md)

**Purpose:** Architecture decision record documenting rationale, alternatives, and stakeholder decisions required.

**Covers:**
- Context (problem, desired outcome)
- Decisions made (5 core policies: time windows, settlement, logging, disputes, messaging)
- Alternatives considered (status quo, all-or-nothing, no-late-joins, pro-rata-only)
- **Open stakeholder decisions** (7 questions requiring approval)
- Success metrics (dispute rate, NPS, refund rate, messaging effectiveness)
- Implementation plan (timeline, rollout strategy, risk mitigation)
- Sign-off section (who needs to approve)

**Audience:** Product, engineering leads, finance, ops, support, stakeholders  
**Status:** Awaiting stakeholder decisions  
**Length:** ~400 lines

**Key Sections:**
- Problem statement with impact analysis
- Decision summary (the 5 core policies adopted)
- Decision alternatives & rationale
- **7 Open Questions** (grace extension, after-session payment, dispute scope, timezone, retroactive, SLA, escalation threshold)
- Success metrics (primary: NPS, dispute rate; secondary: join timing distribution)
- Implementation timeline (Phase 1–6, 5 weeks)
- Risk matrix & mitigations
- Assumptions & dependencies
- Sign-off / approval requested

---

### 4. **Quick Reference Guide**
📄 [`LATE_JOINER_QUICK_REFERENCE.md`](./LATE_JOINER_QUICK_REFERENCE.md)

**Purpose:** One-page cheat sheet for developers, support, and product ops implementing this framework.

**Covers:**
- Time windows table (5 windows, token/payment per window)
- Settlement formula (with worked example)
- Decision tree (token mint logic, condensed)
- Event logging & metrics (collections, fields)
- Dispute flow (5-step workflow, happy path)
- Messaging checklist (email, call page, post-session, provider)
- Key constants (early grace 10 min, acceptable late 15 min, grace ext 5 min)
- Firestore collections summary
- Testing checklist (7 time-window tests, 5 settlement tests, 3 dispute tests)
- Rollout timeline (5 weeks)
- Success metrics targets
- Stakeholder decisions needed (4 major decisions)
- Links to full docs

**Audience:** Developers in a hurry, QA, ops, support  
**Status:** Reference (companion to framework & spec)  
**Length:** ~350 lines

**Key Sections:**
- ASCII time-window diagram
- Settlement formula + examples table
- Condensed decision tree
- Collections snapshot
- Test checklist (one-liners)
- Links to full documents

---

## How to Use These Documents

### If you're...

**A Product Manager:**
1. Start with **ADR-0001** (decisions made, open questions)
2. Review **Framework** (problem, principles, design)
3. Review **Quick Reference** (time windows, settlement, metrics)
4. Answer the 7 open questions in ADR-0001

**An Engineer (Backend/Cloud Functions):**
1. Start with **Quick Reference** (constants, formulas, decision tree)
2. Review **Spec 0004** (functional requirements, function signatures, pseudocode)
3. Read **Framework** (design context, tradeoffs)
4. Use Spec 0004 as implementation checklist

**An Engineer (Frontend/React):**
1. Review **Quick Reference** (time windows, messaging)
2. Read **Spec 0004** section "Client Implementation" (component updates, UX states)
3. Review **Framework** (messaging recommendations, UI/UX section)

**QA/Test Engineer:**
1. Review **Quick Reference** (testing checklist)
2. Read **Spec 0004** section "Testing Strategy" (test cases, SLOs)
3. Review **Framework** (error scenarios, edge cases)

**A Support Agent:**
1. Review **Quick Reference** (time windows, settlement formula, dispute flow)
2. Skim **Framework** (sections: messaging, dispute resolution)
3. Bookmark **Quick Reference** for reference while answering support tickets

**An Architect Planning Future Work:**
1. Start with **Framework** (full design context, tradeoffs, open questions)
2. Review **ADR-0001** (decisions, dependencies, risks)
3. Ref **Spec 0004** (data model, API contracts)
4. Consider follow-up specs (e.g., Spec 0005: "Consultation Quality Disputes")

---

## Document Dependencies

```
ADR-0001 (Decision Record)
  ├─ Framework (full design)
  │   ├─ Spec 0004 (technical details)
  │   └─ Quick Reference (cheat sheet)
  └─ Links to: Architecture.md, current code (getStreamVideoToken)
```

- **Framework** assumes you've read **ADR-0001** (or at least understand the 5 core decisions)
- **Spec 0004** is implementation-ready; requires **Framework** context for why these decisions were made
- **Quick Reference** distills all three for quick lookup (no deep context needed)

---

## Key Constants & Formulas

### Time Windows
```
Early grace:       T - 10 min to T
Acceptable late:   T to T + 15 min
Late joinable:     T + 15 min to T + D
Grace extension:   T + D to T + D + 5 min
Hard cutoff:       T + D + 5 min onwards
```

### Settlement (Late Join)
```
settledAmount = originalAmount × (minutesRemaining / totalMinutes)

Example: 2-hour booking, join at T+50 min
→ settledAmount = ₦30,000 × (70 / 120) = ₦17,500 (58%)
```

### Collections (New)
```
consultationSessions/{orderId}     — Session events, metrics, settlement
consultationDisputes/{disputeId}   — Dispute lifecycle & resolution
```

---

## Firestore Changes

### New Collections
- `consultationSessions/{orderId}` (backend-write, immutable session logs)
- `consultationDisputes/{disputeId}` (backend/client-write, dispute lifecycle)

### Modified Collections
- `orders/{id}` — Add fields: `lateJoinData`, `settledAmount`, `paymentAdjustmentReason`, `paymentAdjustmentFactor`

### Security Rules
All new collections are backend-write-only; clients read their own (participant), admin reads all.

---

## Implementation Checklist

Phase 1–2: Data model + token minting (Week 1–2)  
Phase 3: Payment settlement (Week 2–3)  
Phase 4: Dispute resolution (Week 3–4)  
Phase 5: Messaging & UX (Week 4)  
Phase 6: Testing & deploy (Week 4–5)

See **Spec 0004** "Implementation Checklist" or **Framework** for detailed breakdown.

---

## Next Steps

### For Stakeholders
1. Read **ADR-0001** (decisions, open questions)
2. Answer the 7 open questions
3. Authorize Phase 1 kickoff
4. Schedule design review with engineering team

### For Engineers
1. Read **Quick Reference** (understand time windows, settlement)
2. Review **Spec 0004** (implementation details)
3. Implement Phase 1 (data model, token minting)
4. Write unit tests (40+ test cases provided)

### For Product/Ops
1. Review **Framework** (design, messaging strategy)
2. Coordinate with support & providers (prep for rollout messaging)
3. Set up monitoring (metrics dashboard: dispute rate, NPS, refund rate)
4. Plan announcement email & help articles

---

## Questions or Feedback?

Refer to the **"Open Questions for Stakeholder Review"** section in **ADR-0001** or post a comment/issue against the framework.

---

**Last Updated:** 2026-09-28  
**Status:** Design proposal (awaiting stakeholder decisions)  
**Related:** `docs/specs/0003-order-tracking-reviews/` (parent spec for disputes & settlement foundation)

