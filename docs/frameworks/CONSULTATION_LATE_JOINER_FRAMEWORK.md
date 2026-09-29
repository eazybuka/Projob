# Security & Ethical Framework: Consultation Late-Joiners

**As of:** 2026-09-28  
**Status:** Design proposal  
**Scope:** EasyBuka (Projob) field-expert consultation booking system

---

## Executive Summary

This framework establishes clear, enforceable rules for when clients join consultations late, protecting both provider and client interests while enabling fair dispute resolution. It introduces:

1. **Granular time windows** (early grace, acceptable late window, hard cutoff) with transparent boundary logic
2. **Token-minting gates** that fail safely for excessive lateness while allowing reasonable grace
3. **In-call event logging** (join/leave timestamps, presence overlap, provider availability) for audit trails
4. **Tiered payment settlement** that adjusts compensation based on actual service delivery rather than booking intent
5. **Dispute resolution data model** that provides forensic evidence for fair resolution
6. **Proactive UI messaging** that sets expectations upfront and confirms constraints at each step

The framework distinguishes between three user scenarios:
- **Scenario 1:** Client joins at T+15 min (within acceptable late window)
- **Scenario 2:** Client joins at T+75 min (past acceptable window, but before session ends)
- **Scenario 3:** Client joins at T+D (after session should have ended)

---

## Problem & Context

### Current State
- Consultation booked for time T with duration D (e.g., 2 hours starting 2:00 PM)
- Provider joins exactly at T (or within grace period)
- System has time window gating (lines 5616–5632 in `functions/src/index.ts`)
- Both sides check: `now < startMs - grace` (too early) and `now > endMs` (too late)
- **If too late, token mint fails** with "This consultation's booked time has passed"
- **No handling for "partially joined" scenario** (valid join but incomplete session)

### Current Constants
```
CALL_JOIN_EARLY_GRACE_MIN = 10 minutes
DEMO_MODE = false  (production timers in effect)
SESSION_START_GRACE_MS = 60 minutes (for service orders; not yet applied to consultations)
```

### Security & Ethical Concerns

#### 1. Unfairness to Provider
- Provider waits 30+ minutes, client still joins → full session owed
- Provider's time is wasted on partial delivery
- Triggers disputes: "Provider wasn't present the whole time"

#### 2. Client Protection Gap
- Client locked out for legitimate reasons (network, notification delay, traffic)
- But should not get full value if they miss majority of session
- No mechanism to "pay for what you got"

#### 3. Fraud Prevention
- **Late-join abuse:** Client books, avoids early payment, joins at last minute to claim "attended"
- **Provider collusion:** Provider marks "attended" without actual overlap
- **Session replay:** System doesn't prevent re-joining an old booking at a different time

#### 4. Dispute Data Gap
- No audit trail: who joined when, session actual duration, who was present
- Impossible to fairly resolve "I paid but only got 10 minutes" disputes

#### 5. Ethical Messaging
- Booking UI doesn't clearly state: "If you're more than 15 min late, you may forfeit payment"
- Call-join page doesn't warn about time cutoffs
- No pre-call reminder on exact session window

---

## Design Principles

1. **Transparency:** Every constraint is visible upfront (booking confirmation, call join page, confirmation email)
2. **Fairness:** Settlement reflects actual service delivery, not booking intent
3. **Graceful degradation:** System accepts reasonable lateness but adjusts payment accordingly
4. **Auditability:** All join/leave events are timestamped and linked to the order
5. **Provider protection:** Waiting provider is never forced to deliver full service to a late joiner without compensation adjustment
6. **Client empathy:** Reasonable technical delays (5–10 min) are forgiven; egregious lateness (30+ min) triggers fair downside
7. **No surprises:** All gating messages are friendly, explain the reason, and show the time window (in user's local timezone)

---

## Time Window State Machine

### Definitions

| Term | Definition | Duration |
|------|-----------|----------|
| **Booked start** | `preferredDate` + `preferredTime` (user's timezone) | T |
| **Early grace** | Time before start when joining is allowed | T - 10 min |
| **Session start** | Earliest a client should join (provider assumed on-call) | T + 0 min |
| **Acceptable late window** | Time after start to join without penalty | T + 0 to T + 15 min |
| **Late but joinable** | Client joins after acceptable window but before end | T + 15 min to T + D |
| **Session end** | Booked duration elapsed; no new joins allowed | T + D |
| **Grace extension** | Provider still on call; joining allowed but capped | T + D to T + D + 5 min |
| **Hard cutoff** | No token issuance, no call join | T + D + 5 min onwards |

### State Diagram

```
        T - 10 min               T                T + 15 min            T + D           T + D + 5 min
            |                    |                   |                   |                |
        [EARLY GRACE]  [ACCEPTABLE LATE]      [LATE JOINABLE]      [GRACE EXT]      [HARD CUTOFF]
            |                    |                   |                   |                |
      ↓ join OK            ↓ join OK            ↓ join OK, adj      ↓ join OK?       ✗ reject
      token issued      token issued          payment adjust    provider discretion   "Expired"
      status: ready      status: ready         status: late      may show msg       no token
```

### Time Window Logic (Pseudocode)

```typescript
function getJoinWindowStatus(
  now: Timestamp,
  bookedStart: Timestamp,
  sessionDuration: hours,
  providerJoinTime?: Timestamp
): JoinWindowStatus {
  
  const startMs = bookedStart.toMillis();
  const endMs = startMs + sessionDuration * 60 * 60 * 1000;
  const nowMs = now.getTime();
  
  const EARLY_GRACE_MS = 10 * 60 * 1000;      // 10 minutes
  const ACCEPTABLE_LATE_MS = 15 * 60 * 1000;  // 15 minutes
  const GRACE_EXTENSION_MS = 5 * 60 * 1000;   // 5 minutes beyond session end
  
  // Check bounds
  if (nowMs < startMs - EARLY_GRACE_MS) {
    return {
      status: 'too_early',
      message: `Call starts at ${formatTime(startMs)}. You can join starting ${formatTime(startMs - EARLY_GRACE_MS)}.`,
      allowed: false,
      reason: 'early'
    };
  }
  
  if (nowMs > endMs + GRACE_EXTENSION_MS) {
    return {
      status: 'expired',
      message: `This consultation ended at ${formatTime(endMs)}. No late joins allowed.`,
      allowed: false,
      reason: 'expired'
    };
  }
  
  // Determine join quality
  if (nowMs <= startMs) {
    return {
      status: 'ready',
      message: null,
      allowed: true,
      reason: 'on_time',
      joinQuality: 'full_session',
      paymentAdjustment: 1.0
    };
  }
  
  if (nowMs <= startMs + ACCEPTABLE_LATE_MS) {
    return {
      status: 'ready',
      message: `You're ${Math.floor((nowMs - startMs) / 60_000)} minutes late. The full session will proceed.`,
      allowed: true,
      reason: 'acceptable_late',
      joinQuality: 'full_session',
      paymentAdjustment: 1.0
    };
  }
  
  if (nowMs <= endMs) {
    const minutesLate = Math.floor((nowMs - startMs) / 60_000);
    const minutesRemaining = Math.floor((endMs - nowMs) / 60_000);
    return {
      status: 'late_but_joinable',
      message: `You're ${minutesLate} minutes late. Only ~${minutesRemaining} minutes remain. You can still join, but payment will be adjusted.`,
      allowed: true,
      reason: 'late_joinable',
      joinQuality: 'partial_session',
      minutesRemaining,
      paymentAdjustment: minutesRemaining / (sessionDuration * 60)
    };
  }
  
  // Between endMs and endMs + GRACE_EXTENSION_MS
  return {
    status: 'grace_extension',
    message: `The session officially ended. The provider may still accept you, but joining now is discretionary.`,
    allowed: true,
    reason: 'grace_extension',
    joinQuality: 'provider_discretion',
    paymentAdjustment: 0.0  // Provider's call
  };
}
```

---

## Token-Minting Decision Tree

### Current Implementation (lines 5621–5632)
```typescript
if (now < startMs - CALL_JOIN_EARLY_GRACE_MIN * 60 * 1000) {
  throw new Error(
    `This consultation is booked for ${startInstant.toLocaleString(...)}.`
  );
}
if (now > endMs) {
  throw new Error("This consultation's booked time has passed.");
}
```

### Proposed Decision Tree

```
┌─ User requests token for order {orderId, userId, expertId}
│
├─ [A] Is user a valid participant?
│  └─ No → REJECT: "You are not part of this consultation"
│
├─ [B] Can we parse booked start time?
│  └─ No (legacy data) → ALLOW (fail open; log warning)
│
├─ [C] Is it before early-grace window?
│  ├─ Yes (now < startMs - 10 min)
│  └─ REJECT: "Call starts at {time}. Join from {earlier time}."
│
├─ [D] Is it after hard cutoff?
│  ├─ Yes (now > endMs + 5 min)
│  └─ REJECT: "This consultation ended at {time}. No late joins."
│
├─ [E] Is it after session end but within grace extension? (endMs ≤ now ≤ endMs+5min)
│  ├─ Yes
│  ├─ ALLOW (token issued)
│  ├─ Mark order: joinedAfterEnd: true, joinTime: now
│  └─ Flag: provider will see "joined after end" UI cue
│
├─ [F] Is it past acceptable late window? (now > startMs + 15 min)
│  ├─ Yes & (now < endMs)
│  ├─ ALLOW (token issued)
│  ├─ Mark order: lateJoinData: {
│  │    joinTime: now,
│  │    minutesLate: (now - startMs) / 60_000,
│  │    minutesRemaining: (endMs - now) / 60_000
│  │  }
│  └─ Payment adjustment calculated later (at settlement)
│
├─ [G] Stamp first-join anchor
│  ├─ If not set: callStartedAt ← now (transaction)
│  └─ Use callStartedAt for Stream validity calculation
│
├─ [H] Mint Stream token
│  ├─ validity_in_seconds = clamp(hours*3600 + 1800, 3600, 86400)
│  └─ Return {success: true, apiKey, token, userId, callStartedAt}
│
└─ On error: REJECT with human message
```

### Token Mint Response Schema (New)

```typescript
interface StreamTokenResponse {
  success: boolean;
  apiKey: string;
  token: string;
  userId: string;
  callStartedAt: number;  // ms since epoch
  
  // NEW: Metadata for client-side UI
  joinWindowStatus?: {
    status: 'ready' | 'late_but_joinable' | 'grace_extension';
    reason: string;
    minutesLate?: number;
    minutesRemaining?: number;
    paymentAdjustment?: number;
    message?: string;
  };
}
```

### Error Messages (Localized, Africa/Lagos timezone)

| Condition | Message | Example |
|-----------|---------|---------|
| Too early | "Call starts at **Monday, 2:00 PM**. You can join from **1:50 PM**." | — |
| On time / acceptable late | (No message) | — |
| Late but joinable | "You're **20 minutes late**. Only ~**40 minutes** remain. Payment will be adjusted." | — |
| Grace extension | "The session officially ended at **4:00 PM**. The provider may still accept you, but joining is at their discretion." | — |
| Expired | "This consultation ended at **4:05 PM**. No late joins allowed." | — |

---

## In-Call Tracking & Event Logging Spec

### New Firestore Collection: `consultationSessions/{orderId}`

Captures forensic evidence for every consultation session.

```typescript
interface ConsultationSessionLog {
  orderId: string;
  consultationId: string;
  userId: string;
  expertId: string;
  
  // Booking intent
  bookedStartAt: Timestamp;      // preferredDate + preferredTime
  bookedDurationHours: number;
  bookedEndAt: Timestamp;        // computed: bookedStartAt + duration
  
  // First-join anchor (set on first token mint)
  callStartedAt: Timestamp;      // when first participant minted a token
  
  // Session participants' actual engagement
  participants: {
    [userId: string]: {
      role: 'client' | 'expert';
      joinedAt: Timestamp;         // when they minted token
      minutesLateOrEarly: number;  // negative = early, positive = late
      leftAt?: Timestamp;          // if they hung up (optional)
      sessionDurationMinutes?: number;  // how long they stayed
      joinQuality: 'on_time' | 'acceptable_late' | 'late_joinable' | 'grace_extension' | 'after_cutoff';
    }
  };
  
  // Computed service delivery metrics
  actualSessionDurationMinutes: number;  // from first join to last leave OR session cutoff
  overlapMinutes: number;                // minutes both client & expert were on call
  providerPresenceMinutes: number;       // minutes expert was on call
  clientPresenceMinutes: number;         // minutes client was on call
  clientStartedLate: boolean;
  clientJoinedAfterSessionEnd: boolean;
  
  // Payment settlement facts
  paymentStatus: 'pending' | 'settled' | 'disputed';
  originalAmount: number;        // kobo
  settledAmount: number;         // kobo (may be < original)
  paymentAdjustmentReason?: string;  // e.g. "late_join_25pct_reduction"
  paymentAdjustmentFactor?: number;  // 1.0 = full, 0.75 = 25% reduction
  
  // Dispute context
  disputeOpenedBy?: string;      // userId if client or expertId if provider
  disputeReason?: string;
  disputeResolvedAt?: Timestamp;
  disputeResolution?: string;
  
  // Audit trail
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

### Event Logging: Trigger Points & Handlers

#### 1. **On Token Mint** (`getStreamVideoToken` function)
Create or update `consultationSessions/{orderId}`:
```typescript
// First token mint for this order?
if (!sessionLog) {
  sessionLog = {
    orderId, userId, expertId, consultationId,
    bookedStartAt: order.preferredDate + order.preferredTime,
    bookedDurationHours: order.hours,
    bookedEndAt: booked start + duration,
    callStartedAt: now,  // first-join anchor
    participants: {},
    createdAt: now,
    updatedAt: now
  };
}

// Record this participant's join
sessionLog.participants[userId] = {
  role: isClient ? 'client' : 'expert',
  joinedAt: now,
  minutesLateOrEarly: (now - bookedStartAt) / 60_000,
  joinQuality: getJoinWindowStatus(...).joinQuality
};

sessionLog.updatedAt = now;
await sessionLog.save();
```

#### 2. **On Call Join Event** (Stream webhook or on-client callback)
Update join timestamp:
```typescript
// Already handled by token mint; could be enriched by Stream webhooks
// if available (not yet integrated)
```

#### 3. **On Call Leave Event** (Stream webhook or client onBeforeLeave)
Record departure:
```typescript
sessionLog.participants[userId].leftAt = now;
sessionLog.participants[userId].sessionDurationMinutes = 
  (now - joinedAt) / 60_000;
sessionLog.updatedAt = now;
```

#### 4. **On Session Auto-Expire** (Scheduler or manual cutoff)
Compute final metrics:
```typescript
const lastLeaveTime = Math.max(
  ...Object.values(participants)
    .map(p => p.leftAt?.toMillis() || 0)
) || callStartedAt;

const sessionEnd = Math.min(lastLeaveTime, bookedEndAt.toMillis());

sessionLog.actualSessionDurationMinutes = (sessionEnd - callStartedAt.toMillis()) / 60_000;

// Overlap: both client and expert on call simultaneously
const clientJoined = participants.client?.joinedAt?.toMillis();
const expertJoined = participants.expert?.joinedAt?.toMillis();
const clientLeft = participants.client?.leftAt?.toMillis() || sessionEnd;
const expertLeft = participants.expert?.leftAt?.toMillis() || sessionEnd;

if (clientJoined && expertJoined) {
  const overlapStart = Math.max(clientJoined, expertJoined);
  const overlapEnd = Math.min(clientLeft, expertLeft);
  sessionLog.overlapMinutes = Math.max(0, (overlapEnd - overlapStart) / 60_000);
}

sessionLog.providerPresenceMinutes = (expertLeft - expertJoined) / 60_000;
sessionLog.clientPresenceMinutes = (clientLeft - clientJoined) / 60_000;
sessionLog.updatedAt = now;
```

---

## Payment Settlement Rules

### Rule Set A: On-Time & Acceptable-Late Joins

**Condition:** Client joins at T + 0 to T + 15 min  
**Payment:** 100% of booked amount  
**Reasoning:** Session delivered in full; minor lateness expected from real-world delays

```
Example: 2-hour consultation booked for 2:00 PM, client joins at 2:12 PM
→ Expert delivers 2 hours, gets 100% payment
```

### Rule Set B: Late Joins (Within Session Duration)

**Condition:** Client joins at T + 15 min to T + D  
**Payment:** Adjusted by actual session duration

```
Formula:
  paymentAdjustmentFactor = minutesRemaining / (totalDurationMinutes)
  settledAmount = originalAmount * paymentAdjustmentFactor
  
Example: 2-hour (120-min) consultation, client joins at T+50 min
→ 70 minutes remain
→ paymentAdjustmentFactor = 70 / 120 = 0.583
→ If original ₦30,000: settled = ₦17,500
→ Reason: "Late join; 58% of session delivered"
```

### Rule Set C: After-Session Joins

**Condition:** Client joins after T + D (and before hard cutoff T + D + 5 min)  
**Payment:** ₦0 OR provider discretionary (configurable)

```
Option 1 (Strict): 0% payment
→ Expert might offer a free "overflow chat" if feeling generous
→ Client should not have been charged

Option 2 (Flexible): Expert marks "completed" at own discretion, settles at 50%
→ Better UX, acknowledges "showed up eventually"
→ Requires provider agreement to over-run

Default: Option 1 (strict, more provider-protective)
```

### Rule Set D: Multi-Party Presence Adjustments

**Condition:** Expert or client repeatedly leaves/rejoin; actual overlap is fragmented  
**Payment:** Adjusted by continuous-presence percentage

```
If two participants were on-call simultaneously for X minutes
out of the booked D minutes:

adjustedPayment = originalAmount × (X / (D×60))

Example: 2-hour consultation, actual overlap was 45 minutes
→ adjustedPayment = 30,000 × (45 / 120) = ₦11,250
→ Reason: "Actual service time 45 minutes; significant presence gap"
```

### Settlement Timing & Triggers

| Trigger | Timing | Action |
|---------|--------|--------|
| Session ends normally | T + D | Mark `orderStatus: completed`, compute settlement |
| Hard cutoff passes | T + D + 5 min | If no join, auto-refund (fraud prevention) |
| Client disputes | Within 7 days | Review `consultationSessions` log, settle fairly |
| Provider reports no-show | Manually | Check log; if client never joined, process refund |

### Settlement Workflow (Pseudocode)

```typescript
async function settleConsultationOrder(orderId: string) {
  const order = await getOrder(orderId);
  const sessionLog = await getConsultationSessionLog(orderId);
  
  let settledAmount = order.amount;
  let adjustmentReason = "";
  let adjustmentFactor = 1.0;
  
  // Case 1: Client never joined
  if (!sessionLog?.participants?.client?.joinedAt) {
    settledAmount = 0;
    adjustmentReason = "no_show_client_refund";
    adjustmentFactor = 0.0;
  }
  
  // Case 2: Client joined after session end
  else if (sessionLog.clientJoinedAfterSessionEnd && !sessionLog.overlapMinutes) {
    settledAmount = 0;
    adjustmentReason = "after_session_end_no_overlap";
    adjustmentFactor = 0.0;
  }
  
  // Case 3: Late join with partial session
  else if (sessionLog.clientStartedLate && sessionLog.overlapMinutes < order.hours * 60) {
    const factor = sessionLog.overlapMinutes / (order.hours * 60);
    settledAmount = Math.floor(order.amount * factor);
    adjustmentReason = "late_join_partial_delivery";
    adjustmentFactor = factor;
  }
  
  // Case 4: On-time or acceptable-late
  else {
    // No adjustment; full amount
  }
  
  // Record settlement
  await updateOrder(orderId, {
    orderStatus: 'completed',
    settledAmount,
    paymentAdjustmentFactor: adjustmentFactor,
    paymentAdjustmentReason: adjustmentReason,
    sessionLog: {
      ...sessionLog,
      paymentStatus: 'settled',
      settledAmount,
      paymentAdjustmentReason: adjustmentReason,
      paymentAdjustmentFactor: adjustmentFactor
    }
  });
  
  // Transfer to wallet/provider payout
  await transferToProviderWallet(order.expertId, settledAmount);
  
  // Notify both parties
  await notifyClient(order.userId, `Payment settled: ₦${settledAmount / 100}`);
  await notifyExpert(order.expertId, `Payment received: ₦${settledAmount / 100}`);
}
```

---

## Dispute Resolution Data Model

### New Firestore Collection: `consultationDisputes/{disputeId}`

```typescript
interface ConsultationDispute {
  disputeId: string;
  orderId: string;
  consultationId: string;
  
  // Parties
  openedBy: 'client' | 'expert';  // who initiated
  clientId: string;
  expertId: string;
  
  // Issue details
  subject: string;  // e.g. "Payment adjusted without notice", "Expert wasn't present"
  description: string;
  evidenceLinks: string[];  // URLs to screenshots, chat exports, etc.
  
  // Timestamp
  createdAt: Timestamp;
  
  // Session facts (auto-populated from consultationSessions log)
  sessionLog: {
    bookedDurationHours: number;
    actualOverlapMinutes: number;
    clientJoinedLate: boolean;
    minutesLate?: number;
    clientPresenceMinutes: number;
    expertPresenceMinutes: number;
  };
  
  // Settlement context
  originalAmount: number;        // kobo
  settledAmount: number;         // kobo
  paymentAdjustmentReason: string;
  paymentAdjustmentFactor: number;
  
  // Dispute state machine
  status: 'open' | 'under_review' | 'resolved' | 'escalated';
  assignedToAdmin?: string;      // Admin UID
  
  // Resolution
  resolution?: {
    decidedAt: Timestamp;
    decidedBy: string;  // Admin UID
    outcome: 'client_refund' | 'expert_keeps_settled' | 'compromise' | 'escalate';
    finalAmount: number;  // kobo (may differ from settled)
    reasoning: string;
    notificationSent: boolean;
  };
  
  // Audit trail
  statusUpdates: Array<{
    timestamp: Timestamp;
    from: string;
    to: string;
    note?: string;
  }>;
}
```

### Dispute Resolution Decision Tree (Admin)

```
┌─ Dispute opened: {orderId, subject, description}
│
├─ [1] Retrieve consultationSessions log
│  └─ Fact-check: join times, presence overlaps, booked vs. actual duration
│
├─ [2] Classify the issue
│  ├─ "I was charged but only got 10 minutes"
│  │  └─ Check: overlapMinutes < booked, paymentAdjustmentFactor already applied?
│  │
│  ├─ "Expert wasn't there the whole time"
│  │  └─ Check: expertPresenceMinutes vs. bookedDuration
│  │
│  ├─ "I was locked out (expired error)"
│  │  └─ Check: clientJoinedAt > bookedEndAt + grace
│  │
│  └─ "Expert marked completed but we only talked 20 minutes"
│     └─ Check: overlapMinutes, status history
│
├─ [3] Determine if dispute is valid
│  ├─ If session log shows no overlap & client joined late:
│  │  └─ VERDICT: "Settlement is correct; no dispute" (close)
│  │
│  ├─ If session log shows expert left after 10 min, client says 2-hour booking:
│  │  └─ VERDICT: "Expert underdelivered" (client owed refund of adjusted portion)
│  │
│  ├─ If client joined at T+90 min in a 2-hour session but claims "I paid full price":
│  │  └─ Check: was paymentAdjustmentFactor = 0.5 applied?
│  │     ├─ If yes → "Correct settlement; no dispute" (close)
│  │     └─ If no → "Billing error; issue refund" (refund)
│  │
│  └─ If overlap is fragmented (5 min, then 10 min, then 5 min = 20 min):
│     └─ VERDICT: "Service was disrupted; settlement based on overlap ₦X is fair" (keep)
│
├─ [4] Issue resolution
│  ├─ No dispute → CLOSE (no action)
│  ├─ Client refund due → Transfer refund to client wallet
│  ├─ Compromise → Offer middle-ground settlement (e.g., 75% instead of 50%)
│  └─ Escalate → Mark for legal/manual review
│
├─ [5] Notify both parties
│  └─ Send email + in-app notification with:
│     - Outcome ("Refund approved", "Settlement confirmed", etc.)
│     - Reasoning (reference session log facts)
│     - Action taken (e.g., "₦7,500 refunded to your wallet")
│
└─ Mark dispute: status = 'resolved' or 'escalated'
```

---

## UI Messaging Recommendations

### 1. Booking Confirmation Email

**Subject:** "Your consultation with [Expert] is confirmed – [Date] [Time]"

**Body (key sections):**
```
Dear [Client],

Your consultation is booked:

Expert:     [Expert Name]
Date:       Monday, 2 October 2026
Time:       2:00 PM – 4:00 PM (Lagos time)
Duration:   2 hours
Amount:     ₦30,000

⏱️ TIMING EXPECTATIONS:
• You can join up to 10 minutes early (1:50 PM).
• Please plan to join by 2:00 PM.
• If you join 15+ minutes late, your session may be shortened 
  and the payment adjusted fairly based on actual time delivered.
• Sessions cannot start more than 30 minutes after the booked time.

[Link to "What to expect" help article]

If you think you'll be late, contact [Expert] in the chat.

Confirm you received this by [Time]. See you soon!

— EasyBuka
```

### 2. Call Join Page (Consultation-Call.tsx)

**Status: On Time**
```
✓ Ready to join!
Your consultation starts now.

[Big GREEN Join Call button]

Expert: [Name]
Duration: 2 hours (ends at 4:00 PM)
```

**Status: Early**
```
⏱️ You're early!
Your consultation starts at 2:00 PM. 
You can join from 1:50 PM onwards.

[DISABLED gray Join Call button]

Countdown: 15 minutes to call start
```

**Status: Acceptable Late (5–15 min)**
```
⏰ You're a few minutes late.
No worries! You can still join the full session.

[Big ORANGE Join Call button]

Expert: [Name]
You're about 7 minutes late.
The full 2-hour session will proceed.
```

**Status: Late but Joinable (15–120 min)**
```
⚠️ You're significantly late.
Important: If you join now, you'll only have ~45 minutes of 
the 2-hour session left. Your payment will be adjusted fairly 
based on the time you actually receive.

[ORANGE Join Call button with warning text]

Adjusted session time:  ~45 minutes remaining
Your payment will adjust to ~37% (₦11,000 of ₦30,000)

Confirm you understand: [Checkbox] Yes, I want to join

[Join Call] [Cancel]
```

**Status: Grace Extension (after session end, within 5 min)**
```
⏰ Session has ended.
The expert may have left the call. Joining now is at their discretion.

[ORANGE Join Call button]

This is at the expert's discretion. If they've left, you may not be able 
to reach them. Consider reaching out via chat first.

[Join Call] [Message Expert] [Cancel]
```

**Status: Expired (after hard cutoff)**
```
❌ This consultation has ended.
You can no longer join calls for this booking.

Booked time: 2:00 PM – 4:00 PM
Cutoff:      4:05 PM
Current time: 4:12 PM

Your payment has been [Action]:
• If you joined: settled fairly based on time attended.
• If you didn't join: fully refunded.

Questions? [Contact Support]
```

### 3. Provider Awareness Banners

**Before Call Starts**
```
📞 Consultation reminder
Client: [Name]
Starts: in 12 minutes (2:00 PM)
Duration: 2 hours

[Mark Ready] [Message Client]
```

**During Call: Client Joined Late**
```
⚠️ Client joined 18 minutes late.
Session time remaining: ~100 minutes.
Payment will be adjusted to ~83% of booked amount.
```

**After Call: Late Join Summary**
```
ℹ️ Session summary
Client joined 25 minutes late.
Actual overlap: 60 minutes of 120 booked.
Payment settled: ₦15,000 (50% of ₦30,000).
```

### 4. Post-Session Messaging

**To Client (On Time)**
```
✓ Consultation complete!
Enjoyed your session with [Expert]?
[Rate & Review]

Your payment: ₦30,000 has been processed.
Next steps: Download invoice / Schedule follow-up
```

**To Client (Late Join)**
```
✓ Consultation complete!

You joined 20 minutes late, so you received 100 minutes 
of your 120-minute booking.

Payment settled: ₦25,000 (83% of ₦30,000)
Adjustment: Fair pricing for time received

[Rate & Review] [View Details] [Dispute This?]
```

**To Expert (All Cases)**
```
✓ Session complete!

Client: [Name]
Booked: 2 hours | Actual overlap: [X] minutes
Payment: ₦[settled] (received within 2 hours)

[Mark Completed] [View Session Log]
```

---

## Implementation Checklist

### Phase 1: Data Model & Core Logic (Week 1–2)

- [ ] Create `consultationSessions/{orderId}` Firestore collection schema
- [ ] Modify `getStreamVideoToken()` to:
  - [ ] Accept `joinWindowStatus` from decision tree
  - [ ] Return status metadata in response
  - [ ] Stamp `lateJoinData` on order if applicable
- [ ] Implement `getJoinWindowStatus()` helper function
- [ ] Add `participantJoinLog` (array) to orders collection to track join events
- [ ] Write unit tests for time window logic (8–10 test cases)

**Test cases:**
- [ ] Client joins at T - 5 min (too early) → reject
- [ ] Client joins at T + 0 min (on time) → allow, full payment
- [ ] Client joins at T + 10 min (acceptable late) → allow, full payment
- [ ] Client joins at T + 20 min (late joinable) → allow, adjust payment
- [ ] Client joins at T + D - 1 min (just before end) → allow, minimal payment
- [ ] Client joins at T + D + 2 min (grace extension) → allow with warning
- [ ] Client joins at T + D + 10 min (expired) → reject
- [ ] Provider joins late, client on time → expert gets presence log
- [ ] Both join late → both logged, settlement adjusted

### Phase 2: Payment Settlement (Week 2–3)

- [ ] Implement `settleConsultationOrder(orderId)` function
  - [ ] Rule Set A (on-time): 100% payment
  - [ ] Rule Set B (late join): pro-rata adjustment
  - [ ] Rule Set C (after session): 0% (or discretionary)
  - [ ] Rule Set D (fragmented presence): overlap-based
- [ ] Update `autoApproveCompletedOrders` scheduler to call settlement
- [ ] Add settlement amount to order doc & payment record
- [ ] Write settlement logic tests (6–8 cases)
- [ ] Audit wallet payout flow (ensure adjusted amounts reach provider)

**Test cases:**
- [ ] 2-hour booking, on-time join, full payment ₦30,000
- [ ] 2-hour booking, 50-min late join, 70 min remain → ₦17,500 (58%)
- [ ] 2-hour booking, client joins 125 min late (after end) → ₦0
- [ ] Both join late (60 min overlap of 120 booked) → ₦15,000 (50%)
- [ ] Client no-show → ₦0, refund triggered
- [ ] Expert no-show (left after 5 min) → settlement by overlap time

### Phase 3: Dispute Resolution (Week 3–4)

- [ ] Create `consultationDisputes/{disputeId}` collection
- [ ] Implement dispute-opening flow:
  - [ ] "Something went wrong?" link on order details
  - [ ] Dispute form: subject, description, evidence links
  - [ ] Auto-attach session log facts
- [ ] Implement admin dispute review UI (dashboard):
  - [ ] List open disputes
  - [ ] Side-by-side: claimed vs. session log
  - [ ] Decision buttons: "Refund", "Keep settled", "Compromise", "Escalate"
- [ ] Implement resolution & notification flow
- [ ] Write dispute logic tests (5–6 cases)

**Test cases:**
- [ ] Client claims "I only got 20 min", log confirms 60 min overlap → no refund
- [ ] Client claims "I paid full but only got 20 min", settlement already 50% → no change
- [ ] Expert left after 10 min, claimed 120 min booked → client refund owed
- [ ] Dispute marked resolved, both parties notified

### Phase 4: UI & Messaging (Week 4)

- [ ] Update booking confirmation email with timing expectations
- [ ] Update call-join page (`consultation-call.tsx`):
  - [ ] Display window status (on-time, late, expired)
  - [ ] Show payment adjustment for late joins
  - [ ] Require checkbox acknowledgment for significant lateness
- [ ] Add provider awareness banners (join time, payment impact)
- [ ] Update post-session messaging (to client: settlement amount + reason)
- [ ] Add "View Session Log" link on order details (for disputes)
- [ ] Test all messaging in different timezones (Lagos ≠ US ≠ UK)

### Phase 5: Testing & Validation (Week 4–5)

- [ ] Manual QA: all 8 time window scenarios
- [ ] Manual QA: settlement calculation for all rule sets
- [ ] Manual QA: dispute workflow end-to-end
- [ ] E2E tests (Playwright):
  - [ ] Client joins early → error, can't mint token
  - [ ] Client joins on-time → call starts, full payment
  - [ ] Client joins 20 min late → warning shown, payment adjusted
  - [ ] Client joins after session end → rejected gracefully
- [ ] Admin dispute UX test: open, review, resolve, notify
- [ ] Check wallet transfers for adjusted amounts
- [ ] Timezone correctness test (verify "2:00 PM Lagos" displays correctly for Nigeria-based user)

### Phase 6: Documentation & Deploy (Week 5)

- [ ] Update `context/architecture.md`:
  - [ ] Add consultation late-joiner section
  - [ ] Document time windows, settlement rules, dispute process
  - [ ] Add sequence diagrams: on-time join vs. late join vs. dispute flow
- [ ] Write runbook: "How to handle a late-join dispute"
- [ ] Update DEMO_MODE constants if needed (payment settlement timers)
- [ ] Deploy Phase 1–2 (data model + token minting) to staging
- [ ] Deploy Phase 3–4 (disputes + UI) to staging
- [ ] Internal stakeholder review (product, ops)
- [ ] Deploy to production in feature flags (canary: 10% → 50% → 100%)
- [ ] Monitor: dispute rate, refund rate, payment discrepancies
- [ ] Declare stable (GA) after 2 weeks, 0 critical issues

---

## Rollout Strategy

### Soft Launch (Staging)
- All new time-window gating active
- Settlement logic auto-applied but NOT shown to users yet
- Dispute form visible but marked [BETA]
- Collect 50+ consultations, review settlement fairness

### Announcement (Product Email)
```
Subject: Clearer rules for consultations

Hi! We're making consultations fairer for everyone:

✓ You can now join up to 15 minutes late without penalty.
✓ If you join later, payment adjusts fairly for actual time.
✓ Full transparency in your session details.

Learn more: [Article]
```

### Gradual Rollout
- Week 1: messaging-only (show time windows, no gating changes)
- Week 2: enable late-join decision tree, show settlement in order details
- Week 3: enable dispute form, notify users
- Week 4: GA, all features live

### Feedback Loop
- Monitor support tickets: "Why was I charged ₦X?"
- Review disputes: are they fair resolutions?
- Survey providers: "Does the late-join handling feel fair?"
- Iterate messaging based on feedback

---

## Success Metrics

| Metric | Target | Why |
|--------|--------|-----|
| Dispute rate | < 2% of late-join consultations | High disputes = confusing rules |
| Settlement fairness (provider NPS) | > 4/5 | Providers trust payment logic |
| Settlement fairness (client NPS) | > 4/5 | Clients feel fees are justified |
| Refund rate (no-shows) | < 5% | Indicates no abuse of late-join fraud |
| On-time join rate | > 70% | Behavior change from messaging |
| Late-but-joinable rate | 15–20% | Expected tech/logistics delays |
| Expired-join attempts | < 5% | Most respect hard cutoff |

---

## Open Questions for Stakeholder Review

1. **Grace extension after session end:** Should expert be allowed to discretionally accept joins between T+D and T+D+5 min? Or hard reject at T+D?
   - Currently proposed: **discretionary** (low risk, high empathy)
   - Alternative: **hard reject at T+D** (stricter, protects provider time)

2. **After-session payment (Rule Set C):** Default to 0% or 50% if expert agrees?
   - Currently proposed: **0% strict** (provider-protective)
   - Alternative: **50% discretionary** (better UX)

3. **Dispute escalation:** Should admins resolve disputes, or involve legal/compliance?
   - Currently proposed: **admin decision for >95%, escalate edge cases**

4. **Timezone handling:** Should system always display "Lagos time" or user's local time?
   - Currently proposed: **always show Lagos + user's local** (e.g., "2:00 PM Lagos / 7:00 AM UK")

5. **Retro-active settlement:** Apply new rules to past late-join consultations?
   - Currently proposed: **no** (too complex; new rules apply going forward)

6. **Session replay prevention:** Should system prevent joining same order twice?
   - Currently proposed: **yes** (only one `callStartedAt` anchor per order)

---

## References

- **Current implementation:** `functions/src/index.ts` lines 5616–5632 (`getStreamVideoToken`)
- **Order model:** `functions/src/index.ts` lines 5600–5610 (order fields)
- **Architecture:** `apps/user/context/architecture.md` (status machines, data model)
- **Related spec:** Spec 0003 (order tracking, reviews, disputes)

---

**Document history:**
- 2026-09-28: Initial design proposal (this document)

