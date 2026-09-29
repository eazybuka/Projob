# Spec 0004: Consultation Late-Joiner Security & Settlement

**Status:** Design proposal  
**Authors:** Claude Code (AI)  
**Date:** 2026-09-28  
**Related:** Framework doc at `docs/frameworks/CONSULTATION_LATE_JOINER_FRAMEWORK.md`

---

## Overview

This specification details the technical requirements for handling consultation late-joiners fairly and transparently. It encompasses time-window gating, token-minting logic, session logging, payment settlement, dispute resolution, and user messaging.

**Scope:** Consultation (field expert) booking system only; service orders are out of scope.

---

## Requirements

### Functional Requirements

#### FR1: Time Window Gating

**Requirement:** System enforces strict time windows for joining consultations.

| Window | Start | End | Allow Join | Adjustment | Reasoning |
|--------|-------|-----|-----------|------------|-----------|
| Early grace | T-10 min | T | ❌ No | — | Prevent accidental early joins |
| Acceptable late | T | T+15 min | ✅ Yes | 0% | Standard tech delays, sympathetic grace |
| Late joinable | T+15 min | T+D | ✅ Yes | Pro-rata | Client gets partial session, pays proportionally |
| Grace extension | T+D | T+D+5 min | ✅ Maybe* | Provider discretion | Respect provider's time boundary |
| Hard cutoff | T+D+5 min | ∞ | ❌ No | — | Prevent stale booking abuse |

*Grace extension join requires explicit provider acceptance or auto-acceptance (TBD policy).

**Implementation:**
- All time calculations use UTC internally; display in Africa/Lagos timezone
- `getStreamVideoToken()` implements the decision tree (see decision tree in framework doc)
- Token mint fails with human-friendly error for out-of-window joins
- Client-side `consultation-call.tsx` pre-checks before requesting token (fail-fast UX)

**Test Cases:**
- [ ] TC1.1: Client at T-15 min → "Too early" error
- [ ] TC1.2: Client at T+0 min → Token issued
- [ ] TC1.3: Client at T+10 min → Token issued, full session
- [ ] TC1.4: Client at T+20 min → Token issued, late join flag
- [ ] TC1.5: Client at T+90 min (in 120-min session) → Token issued, ~50 min remain
- [ ] TC1.6: Client at T+D → Token issued, grace extension
- [ ] TC1.7: Client at T+D+10 min → "Expired" error

---

#### FR2: Session Event Logging

**Requirement:** All join/leave events are logged to `consultationSessions/{orderId}` for auditability.

**Logged Events:**
1. **Token mint** → Record participant, join time, join quality
2. **Call join** (Stream webhook) → Confirm presence start
3. **Call leave** (Stream webhook or client callback) → Record leave time, duration
4. **Session auto-expire** → Compute final metrics (overlap, presence times)

**Data Model:**

```typescript
interface ConsultationSessionLog {
  orderId: string;
  consultationId: string;
  userId: string;
  expertId: string;
  
  // Booking contract
  bookedStartAt: Timestamp;
  bookedDurationHours: number;
  bookedEndAt: Timestamp;
  
  // First-join anchor
  callStartedAt: Timestamp;
  
  // Participants' actual engagement
  participants: {
    [userId: string]: {
      role: 'client' | 'expert';
      joinedAt: Timestamp;
      minutesLateOrEarly: number;
      leftAt?: Timestamp;
      sessionDurationMinutes?: number;
      joinQuality: JoinQualityType;
    }
  };
  
  // Computed metrics
  actualSessionDurationMinutes: number;
  overlapMinutes: number;
  providerPresenceMinutes: number;
  clientPresenceMinutes: number;
  clientStartedLate: boolean;
  clientJoinedAfterSessionEnd: boolean;
  
  // Payment settlement
  paymentStatus: 'pending' | 'settled' | 'disputed';
  originalAmount: number;
  settledAmount: number;
  paymentAdjustmentReason?: string;
  paymentAdjustmentFactor?: number;
  
  // Timestamps
  createdAt: Timestamp;
  updatedAt: Timestamp;
}
```

**Implementation:**
- On token mint: Create session log if not exists, record participant
- On Stream webhook (join/leave): Update participant's join/leave timestamps
- On session cutoff (scheduler or manual): Compute final metrics
- All writes use transaction to ensure consistency

**Test Cases:**
- [ ] TC2.1: Token mint creates session log
- [ ] TC2.2: Second token mint updates same log (no duplicate)
- [ ] TC2.3: Join event records exact timestamp
- [ ] TC2.4: Leave event records duration
- [ ] TC2.5: Overlap calculation correct (both on call same time)
- [ ] TC2.6: No overlap scenario (disjoint join/leave)

---

#### FR3: Payment Settlement

**Requirement:** Payment amount reflects actual service delivery, not booking intent.

**Settlement Rules:**

| Scenario | Condition | Payment | Formula |
|----------|-----------|---------|---------|
| On-time | Join at T to T+15 min | 100% | originalAmount |
| Late joinable | Join at T+15 to T+D | Pro-rata | originalAmount × (minutesRemaining / totalMinutes) |
| After-session | Join at T+D to T+D+5 min | 0% or provider discretion | 0 or originalAmount × 0.5 |
| No-show | Never joined | 0% | 0 (full refund) |
| Fragmented presence | Interrupted on-call time | Overlap-based | originalAmount × (overlapMinutes / bookedMinutes) |

**Settlement Timing:**
- **Auto-settle:** On session end (T+D), compute and apply settlement
- **Dispute settle:** When dispute resolved, apply admin decision
- **Refund trigger:** On no-show or after hard cutoff with no join

**Implementation:**
- `settleConsultationOrder(orderId)` called by `autoApproveCompletedOrders` scheduler
- Settlement amount written to order doc as `settledAmount` + `paymentAdjustmentReason`
- Payouts to provider wallet use settled amount
- Client charged at payment time (full booking); refund or adjustment on settlement

**Test Cases:**
- [ ] TC3.1: On-time join, 2-hour booking → 100% settled
- [ ] TC3.2: Join at T+50 min in 2-hour booking → ~58% settled
- [ ] TC3.3: Join at T+120 min (after 2-hour session) → 0% settled
- [ ] TC3.4: Client no-show → 0% settled, refund
- [ ] TC3.5: 60-min overlap of 120-min booking → 50% settled
- [ ] TC3.6: Multiple join/leave cycles → overlap sum used

---

#### FR4: Dispute Resolution

**Requirement:** Fair, evidence-based dispute resolution using session logs.

**Dispute Lifecycle:**
1. **Open:** Client or expert initiates (link on order details)
2. **Review:** Admin reviews session log + claim
3. **Decide:** Admin selects outcome (refund, keep settled, compromise, escalate)
4. **Notify:** Both parties informed of resolution + reasoning
5. **Settle:** Refunds processed, dispute closed

**Data Model:**

```typescript
interface ConsultationDispute {
  disputeId: string;
  orderId: string;
  openedBy: 'client' | 'expert';
  clientId: string;
  expertId: string;
  
  // Claim details
  subject: string;
  description: string;
  evidenceLinks: string[];
  createdAt: Timestamp;
  
  // Auto-attached facts
  sessionLog: {
    bookedDurationHours: number;
    actualOverlapMinutes: number;
    clientPresenceMinutes: number;
    expertPresenceMinutes: number;
    clientJoinedLate: boolean;
    minutesLate?: number;
  };
  
  // Settlement context
  originalAmount: number;
  settledAmount: number;
  paymentAdjustmentReason: string;
  
  // Resolution
  status: 'open' | 'under_review' | 'resolved' | 'escalated';
  resolution?: {
    decidedAt: Timestamp;
    decidedBy: string;  // Admin UID
    outcome: 'client_refund' | 'expert_keeps' | 'compromise' | 'escalate';
    finalAmount: number;
    reasoning: string;
  };
  
  // Audit
  statusUpdates: Array<{timestamp: Timestamp; from: string; to: string; note?: string}>;
}
```

**Resolution Outcomes:**

| Outcome | When | Action | Example |
|---------|------|--------|---------|
| **client_refund** | Settlement too low or no-show | Refund to client wallet | Join was late, session ended early → full refund |
| **expert_keeps** | Settlement is fair | Keep settled amount | Log confirms pro-rata is correct |
| **compromise** | Partial error | Split difference | Expert somewhat at fault → 75% settled (25% refund) |
| **escalate** | Unclear, needs legal/ops review | Mark for manual review | Session log is incomplete or claim suspicious |

**Implementation:**
- Dispute form on order details page
- Admin dashboard: list disputes, side-by-side session log vs. claim
- Decision buttons trigger resolution (refund, escalate, etc.)
- Notification email/in-app to both parties

**Test Cases:**
- [ ] TC4.1: Client claims late-join unfair, log confirms → no refund, dispute closed
- [ ] TC4.2: Client claims expert left early, log confirms 10 min overlap → refund issued
- [ ] TC4.3: Client claims locked out, joined after hard cutoff → dispute escalated
- [ ] TC4.4: Expert claims client never showed → log confirms, refund processed
- [ ] TC4.5: Both dispute, log shows overlap = settlement fair → closed, no change

---

#### FR5: User Messaging

**Requirement:** Clear, proactive messaging sets expectations and prevents surprises.

**Messaging Touchpoints:**

1. **Booking Confirmation Email**
   - Reiterate timing: "Join between [T-10 min] and [T+15 min] for full session"
   - Warn: "Later joins may reduce session time and adjust payment"
   - CTA: Link to timing help article

2. **Call Join Page (`consultation-call.tsx`)**
   - Display join window status (on-time, late, expired)
   - Show payment adjustment if applicable
   - Require checkbox for risky (very late) joins
   - "Message expert" option if Grace extension

3. **Provider Awareness (during call)**
   - Banner: "Client joined [X] min late"
   - "Payment adjusted to [Y]% due to late join"

4. **Post-Session Notification**
   - Settlement amount + reason
   - "Joined 20 min late, received 100 min of 120 → 83% payment"
   - "Dispute?" link

5. **Dispute Resolution Notification**
   - Outcome (refund approved, settled, escalated)
   - Reasoning with session facts
   - Action (amount transferred, etc.)

**Implementation:**
- Email templates (nodemailer in functions)
- In-call page messaging (React components)
- In-app notifications (FCM)
- All timestamps displayed in Africa/Lagos timezone (no confusion)

**Test Cases:**
- [ ] TC5.1: Booking email includes timing expectations
- [ ] TC5.2: Join page shows status correctly (on-time vs. late)
- [ ] TC5.3: Late-join warning requires checkbox to proceed
- [ ] TC5.4: Post-session email explains settlement
- [ ] TC5.5: Dispute resolution email includes reasoning

---

### Non-Functional Requirements

#### NFR1: Consistency
- Session log is source of truth for all settlement decisions
- Settlement must be idempotent (same order → same amount, always)
- Dispute resolution must be reproducible (same facts → same outcome)

#### NFR2: Performance
- Token mint < 200 ms (includes Firestore transaction)
- Session log create/update < 500 ms
- Settlement calculation < 1 s (background job)
- Dispute list query < 2 s (admin dashboard)

#### NFR3: Auditability
- All session events timestamped and immutable
- All settlement decisions logged with reasoning
- All dispute resolutions include admin identity + timestamp
- Firestore backup strategy covers all new collections

#### NFR4: Fairness
- Settlement algorithm reviewed and approved by product + ops
- Dispute outcomes validated by 3 sample disputes (QA)
- Provider feedback loop: NPS > 4/5 on payment fairness
- Client feedback loop: NPS > 4/5 on late-join policy

#### NFR5: Observability
- Log all token mints with window status (for failure analysis)
- Log all settlement calculations (for audit)
- Log all disputes opened/resolved (for trend analysis)
- Metrics: dispute rate, refund rate, on-time join %, late-join %

---

## Data Model Changes

### New Firestore Collections

#### 1. `consultationSessions/{orderId}`
- **Purpose:** Immutable event log for each consultation session
- **Owner:** Backend-write only (Cloud Function)
- **Read access:** Client (own), Expert (own), Admin (all)
- **TTL:** Never (permanent audit trail)
- **Schema:** See FR2 above

#### 2. `consultationDisputes/{disputeId}`
- **Purpose:** Track dispute lifecycle and resolution
- **Owner:** Backend-write only (Cloud Function); client reads own
- **Read access:** Client (own), Expert (own), Admin (all)
- **TTL:** 30 days after resolution (archive then delete)
- **Schema:** See FR4 above

### Modified Collections

#### `orders` (existing)
**Add fields:**
```typescript
// Late-join tracking
lateJoinData?: {
  joinedAt: Timestamp;
  minutesLate: number;
  minutesRemaining: number;
  joinQuality: string;  // 'on_time' | 'acceptable_late' | 'late_joinable' | 'grace_extension'
};

// Settlement metadata
settledAmount: number;  // kobo (may differ from original)
paymentAdjustmentReason?: string;  // 'late_join_pro_rata' | 'no_show_refund' | etc.
paymentAdjustmentFactor?: number;  // 1.0 = full, 0.5 = half, 0.0 = none
```

---

## Backend Implementation (Cloud Functions)

### New/Modified Functions

#### 1. `getStreamVideoToken(orderId, userId)` — MODIFIED

```typescript
/**
 * Mints a Stream Video user token for a consultation.
 * SECURITY: Only consultation participants (client or expert) can mint tokens.
 * TIME-GATED: Rejects joins outside booked window.
 * LATE-JOINER AWARE: Stamps join metadata for settlement.
 */
export const getStreamVideoToken = onCall(
  {region: "us-central1", secrets: ["STREAM_API_KEY", "STREAM_API_SECRET"]},
  async (request) => {
    try {
      const {orderId} = request.data;
      const userId = request.auth?.uid;
      if (!userId) throw new Error("Not authenticated");

      // 1. Fetch order
      const orderRef = firestore.collection("orders").doc(orderId);
      const orderSnap = await orderRef.get();
      const order = orderSnap.data();
      if (!order) throw new Error("Consultation not found");

      // 2. Verify participant
      const isParticipant = userId === order.userId || userId === order.expertId;
      if (!isParticipant) throw new Error("Not a participant");

      // 3. Check time window
      const startInstant = toWatInstant(order.preferredDate, order.preferredTime);
      if (startInstant) {
        const now = Date.now();
        const startMs = startInstant.getTime();
        const endMs = order.sessionEndsAt?.toMillis?.() ?? startMs + order.hours * 60 * 60 * 1000;

        // Implement decision tree from FR1
        const windowStatus = getJoinWindowStatus(now, startMs, endMs, order.hours);
        if (!windowStatus.allowed) {
          throw new Error(windowStatus.message);
        }

        // 4. Stamp late-join metadata
        if (windowStatus.reason === 'late_joinable' || windowStatus.reason === 'grace_extension') {
          await orderRef.update({
            lateJoinData: {
              joinedAt: admin.firestore.Timestamp.now(),
              minutesLate: windowStatus.minutesLate || 0,
              minutesRemaining: windowStatus.minutesRemaining || 0,
              joinQuality: windowStatus.joinQuality
            }
          });
        }

        // 5. Record session log
        const sessionRef = firestore.collection("consultationSessions").doc(orderId);
        const sessionSnap = await sessionRef.get();
        const session = sessionSnap.data() || {
          orderId, userId: order.userId, expertId: order.expertId,
          consultationId: order.consultationId,
          bookedStartAt: startInstant,
          bookedDurationHours: order.hours,
          bookedEndAt: new Date(endMs),
          callStartedAt: admin.firestore.Timestamp.now(),
          participants: {},
          createdAt: admin.firestore.Timestamp.now()
        };
        session.participants[userId] = {
          role: userId === order.userId ? 'client' : 'expert',
          joinedAt: admin.firestore.Timestamp.now(),
          minutesLateOrEarly: (now - startMs) / 60_000,
          joinQuality: windowStatus.joinQuality
        };
        session.updatedAt = admin.firestore.Timestamp.now();
        await sessionRef.set(session, {merge: true});
      }

      // 6. First-join anchor (idempotent)
      const callStartedAtMs = await firestore.runTransaction(async (tx) => {
        const fresh = await tx.get(orderRef);
        const existing = fresh.data()?.callStartedAt;
        if (existing?.toMillis) return existing.toMillis();
        const now_ts = admin.firestore.Timestamp.now();
        tx.update(orderRef, {callStartedAt: now_ts});
        return now_ts.toMillis();
      });

      // 7. Mint token (existing logic)
      const apiKey = (process.env.STREAM_API_KEY || "").trim();
      const apiSecret = (process.env.STREAM_API_SECRET || "").trim();
      if (!apiKey || !apiSecret) throw new Error("Video not configured");

      const client = new StreamClient(apiKey, apiSecret);
      const streamName = userId === order.userId 
        ? order.userName || "User"
        : order.expertName || order.providerName || "Expert";

      await client.upsertUsers([{id: userId, name: streamName, role: "user"}]);

      const validity = Math.min(Math.max(order.hours * 3600 + 1800, 3600), 86400);
      const token = client.generateUserToken({user_id: userId, validity_in_seconds: validity});

      return {
        success: true,
        apiKey,
        token,
        userId,
        callStartedAt: callStartedAtMs,
        joinWindowStatus: windowStatus  // NEW: return status for client-side UI
      };
    } catch (error: any) {
      logger.error("❌ getStreamVideoToken:", error);
      throw new Error(error?.message || "Could not start call");
    }
  }
);
```

#### 2. `getJoinWindowStatus(now, startMs, endMs, hours)` — NEW

Helper function implementing time window logic from FR1.

```typescript
interface JoinWindowStatus {
  allowed: boolean;
  status: string;  // 'too_early' | 'ready' | 'late_but_joinable' | 'grace_extension' | 'expired'
  reason: string;
  message?: string;
  joinQuality?: string;
  minutesLate?: number;
  minutesRemaining?: number;
  paymentAdjustment?: number;
}

function getJoinWindowStatus(
  now: number,  // ms since epoch
  startMs: number,
  endMs: number,
  hours: number
): JoinWindowStatus {
  const EARLY_GRACE_MS = 10 * 60 * 1000;
  const ACCEPTABLE_LATE_MS = 15 * 60 * 1000;
  const GRACE_EXTENSION_MS = 5 * 60 * 1000;

  if (now < startMs - EARLY_GRACE_MS) {
    return {
      allowed: false,
      status: 'too_early',
      reason: 'early',
      message: `Call starts at ${new Date(startMs).toLocaleString('en-NG', {timeZone: 'Africa/Lagos', dateStyle: 'medium', timeStyle: 'short'})}. Join from ${new Date(startMs - EARLY_GRACE_MS).toLocaleTimeString('en-NG', {timeZone: 'Africa/Lagos', timeStyle: 'short'})}.`
    };
  }

  if (now > endMs + GRACE_EXTENSION_MS) {
    return {
      allowed: false,
      status: 'expired',
      reason: 'expired',
      message: `This consultation ended at ${new Date(endMs).toLocaleTimeString('en-NG', {timeZone: 'Africa/Lagos', timeStyle: 'short'})}. No late joins allowed.`
    };
  }

  if (now <= startMs) {
    return {
      allowed: true,
      status: 'ready',
      reason: 'on_time',
      joinQuality: 'on_time',
      paymentAdjustment: 1.0
    };
  }

  if (now <= startMs + ACCEPTABLE_LATE_MS) {
    const minutesLate = Math.floor((now - startMs) / 60_000);
    return {
      allowed: true,
      status: 'ready',
      reason: 'acceptable_late',
      message: `You're ${minutesLate} minute(s) late. Full session will proceed.`,
      joinQuality: 'acceptable_late',
      minutesLate,
      paymentAdjustment: 1.0
    };
  }

  if (now <= endMs) {
    const minutesLate = Math.floor((now - startMs) / 60_000);
    const minutesRemaining = Math.floor((endMs - now) / 60_000);
    const paymentAdjust = minutesRemaining / (hours * 60);
    return {
      allowed: true,
      status: 'late_but_joinable',
      reason: 'late_joinable',
      message: `You're ${minutesLate} minutes late. Only ~${minutesRemaining} minutes remain. Payment will be adjusted.`,
      joinQuality: 'late_joinable',
      minutesLate,
      minutesRemaining,
      paymentAdjustment: paymentAdjust
    };
  }

  // Between endMs and endMs + GRACE_EXTENSION_MS
  return {
    allowed: true,
    status: 'grace_extension',
    reason: 'grace_extension',
    message: `Session officially ended. Provider may still accept you.`,
    joinQuality: 'grace_extension',
    paymentAdjustment: 0.0
  };
}
```

#### 3. `settleConsultationOrder(orderId)` — NEW

Called by `autoApproveCompletedOrders` scheduler to settle payment based on actual session delivery.

```typescript
/**
 * Settle a completed consultation order based on session log.
 * Applies late-join adjustments and records settlement.
 */
async function settleConsultationOrder(orderId: string): Promise<void> {
  try {
    const orderRef = firestore.collection("orders").doc(orderId);
    const order = (await orderRef.get()).data();
    if (!order) {
      logger.warn(`Order not found: ${orderId}`);
      return;
    }

    const sessionRef = firestore.collection("consultationSessions").doc(orderId);
    const session = (await sessionRef.get()).data();

    let settledAmount = order.amount;
    let reason = "";
    let factor = 1.0;

    // Case 1: Client never joined
    if (!session?.participants?.[order.userId]?.joinedAt) {
      settledAmount = 0;
      reason = "no_show_client_refund";
      factor = 0.0;
    }
    // Case 2: Client joined after session end (grace extension but no overlap)
    else if (
      session?.clientJoinedAfterSessionEnd &&
      !session?.overlapMinutes
    ) {
      settledAmount = 0;
      reason = "after_session_end_no_overlap";
      factor = 0.0;
    }
    // Case 3: Late join with partial overlap
    else if (session?.overlapMinutes && session.overlapMinutes < order.hours * 60) {
      const totalMinutes = order.hours * 60;
      factor = session.overlapMinutes / totalMinutes;
      settledAmount = Math.floor(order.amount * factor);
      reason = `late_join_partial_overlap_${Math.round(factor * 100)}pct`;
    }
    // Case 4: On-time or acceptable-late (full session)

    // Update order with settlement
    await orderRef.update({
      orderStatus: 'completed',
      settledAmount,
      paymentAdjustmentFactor: factor,
      paymentAdjustmentReason: reason,
      updatedAt: admin.firestore.Timestamp.now()
    });

    // Update session log
    await sessionRef.update({
      paymentStatus: 'settled',
      settledAmount,
      paymentAdjustmentReason: reason,
      paymentAdjustmentFactor: factor,
      updatedAt: admin.firestore.Timestamp.now()
    });

    // Transfer to provider wallet
    await transferToWallet(order.expertId, settledAmount, {
      reference: orderId,
      reason: `Consultation settlement: ${reason}`,
      sourceOrderId: orderId
    });

    // Notify both parties
    await sendMailWithRetry({
      to: order.userEmail,
      subject: "Your consultation session summary",
      html: renderConsultationSettledEmail(order, settledAmount, reason)
    });

    await sendMailWithRetry({
      to: order.expertEmail,
      subject: "Payment received for consultation",
      html: renderConsultationPaidEmail(order, settledAmount)
    });

    logger.info(`✓ Settled consultation ${orderId}: ${settledAmount} kobo (${reason})`);
  } catch (error) {
    logger.error(`❌ settleConsultationOrder ${orderId}:`, error);
    throw error;
  }
}
```

#### 4. `onOpenConsultationDispute(...)` — NEW (Callable)

Opens a dispute on a completed consultation.

```typescript
export const openConsultationDispute = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      const {orderId, subject, description, evidenceLinks} = request.data;
      const userId = request.auth?.uid;
      if (!userId) throw new Error("Not authenticated");

      // Verify order exists and user is participant
      const order = (await firestore.collection("orders").doc(orderId).get()).data();
      if (!order) throw new Error("Order not found");
      if (userId !== order.userId && userId !== order.expertId) {
        throw new Error("Not a participant");
      }

      // Fetch session log
      const session = (await firestore.collection("consultationSessions").doc(orderId).get()).data();

      // Create dispute
      const disputeRef = firestore.collection("consultationDisputes").doc();
      const dispute = {
        disputeId: disputeRef.id,
        orderId,
        consultationId: order.consultationId,
        openedBy: userId === order.userId ? 'client' : 'expert',
        clientId: order.userId,
        expertId: order.expertId,
        subject,
        description,
        evidenceLinks,
        createdAt: admin.firestore.Timestamp.now(),
        sessionLog: session ? {
          bookedDurationHours: order.hours,
          actualOverlapMinutes: session.overlapMinutes,
          clientJoinedLate: session.clientStartedLate,
          minutesLate: session.participants?.[order.userId]?.minutesLateOrEarly,
          clientPresenceMinutes: session.clientPresenceMinutes,
          expertPresenceMinutes: session.providerPresenceMinutes
        } : null,
        originalAmount: order.amount,
        settledAmount: order.settledAmount,
        paymentAdjustmentReason: order.paymentAdjustmentReason,
        status: 'open',
        statusUpdates: [{
          timestamp: admin.firestore.Timestamp.now(),
          from: 'system',
          to: 'open',
          note: 'Dispute opened'
        }]
      };

      await disputeRef.set(dispute);

      // Notify admin + other party
      await sendMailWithRetry({
        to: "support@easybuka.com",
        subject: `NEW DISPUTE: Consultation ${orderId}`,
        html: `<p>Dispute opened by ${dispute.openedBy}: ${subject}</p><p>${description}</p><p>[Link to admin dashboard]</p>`
      });

      return {success: true, disputeId: disputeRef.id};
    } catch (error: any) {
      logger.error("❌ openConsultationDispute:", error);
      throw new Error(error?.message || "Could not open dispute");
    }
  }
);
```

#### 5. `resolveConsultationDispute(...)` — NEW (Callable, admin-only)

Resolves a dispute with admin decision.

```typescript
export const resolveConsultationDispute = onCall(
  {region: "us-central1"},
  async (request) => {
    try {
      const {disputeId, outcome, finalAmount, reasoning} = request.data;
      const adminId = request.auth?.uid;
      if (!adminId) throw new Error("Not authenticated");
      if (!isAdmin(adminId)) throw new Error("Admin only");

      const disputeRef = firestore.collection("consultationDisputes").doc(disputeId);
      const dispute = (await disputeRef.get()).data();
      if (!dispute) throw new Error("Dispute not found");

      // Process resolution
      let refundAmount = 0;
      if (outcome === 'client_refund') {
        refundAmount = dispute.originalAmount - dispute.settledAmount;
      } else if (outcome === 'compromise') {
        refundAmount = dispute.originalAmount - finalAmount;
      }

      // Update dispute
      await disputeRef.update({
        status: 'resolved',
        resolution: {
          decidedAt: admin.firestore.Timestamp.now(),
          decidedBy: adminId,
          outcome,
          finalAmount: finalAmount || dispute.settledAmount,
          reasoning
        },
        statusUpdates: admin.firestore.FieldValue.arrayUnion({
          timestamp: admin.firestore.Timestamp.now(),
          from: 'open',
          to: 'resolved',
          note: `${outcome}: ${reasoning}`
        })
      });

      // Process refund if needed
      if (refundAmount > 0) {
        await refundToWallet(dispute.clientId, refundAmount, {
          reference: dispute.orderId,
          reason: `Dispute resolution: ${outcome}`
        });
      }

      // Notify both parties
      const subject = outcome === 'client_refund' ? 'Dispute resolved: refund approved' : 'Dispute resolved';
      await sendMailWithRetry({
        to: (await firestore.collection("users").doc(dispute.clientId).get()).data()?.email,
        subject,
        html: renderDisputeResolutionEmail('client', outcome, finalAmount, reasoning)
      });
      await sendMailWithRetry({
        to: (await firestore.collection("users").doc(dispute.expertId).get()).data()?.email,
        subject,
        html: renderDisputeResolutionEmail('expert', outcome, finalAmount, reasoning)
      });

      logger.info(`✓ Resolved dispute ${disputeId}: ${outcome}`);
      return {success: true};
    } catch (error: any) {
      logger.error("❌ resolveConsultationDispute:", error);
      throw new Error(error?.message || "Could not resolve dispute");
    }
  }
);
```

---

## Client Implementation (React)

### UI: Consultation Call Page (`consultation-call.tsx`) — MODIFIED

Display join window status and payment adjustment warnings.

```typescript
interface ConsultationCallProps {
  orderId: string;
}

export default function ConsultationCall({orderId}: ConsultationCallProps) {
  const [order, setOrder] = useState<Order | null>(null);
  const [joinStatus, setJoinStatus] = useState<'ready' | 'early' | 'late' | 'expired' | null>(null);
  const [paymentAdjustment, setPaymentAdjustment] = useState<number>(1.0);
  const [ackLateJoin, setAckLateJoin] = useState(false);

  // Check time window before rendering
  useEffect(() => {
    if (!order) return;

    const startMs = new Date(order.preferredDate + " " + order.preferredTime).getTime();
    const endMs = startMs + order.hours * 60 * 60 * 1000;
    const now = Date.now();

    const EARLY_GRACE_MS = 10 * 60 * 1000;
    const ACCEPTABLE_LATE_MS = 15 * 60 * 1000;
    const GRACE_EXT_MS = 5 * 60 * 1000;

    if (now < startMs - EARLY_GRACE_MS) {
      setJoinStatus('early');
    } else if (now > endMs + GRACE_EXT_MS) {
      setJoinStatus('expired');
    } else if (now <= startMs + ACCEPTABLE_LATE_MS) {
      setJoinStatus('ready');
      setPaymentAdjustment(1.0);
    } else if (now <= endMs) {
      setJoinStatus('late');
      const remaining = endMs - now;
      const total = order.hours * 60 * 60 * 1000;
      setPaymentAdjustment(remaining / total);
    } else {
      setJoinStatus('late');  // Grace extension
      setPaymentAdjustment(0.0);
    }
  }, [order]);

  const handleJoinCall = async () => {
    if (joinStatus === 'early' || joinStatus === 'expired') {
      toast.error("Cannot join at this time");
      return;
    }

    if (joinStatus === 'late' && paymentAdjustment < 0.5 && !ackLateJoin) {
      toast.error("Please acknowledge late-join adjustment");
      return;
    }

    try {
      const res = await mintStreamToken(orderId);
      if (res.joinWindowStatus?.status === 'expired') {
        toast.error(res.joinWindowStatus.message);
        return;
      }
      // Connect to Stream call...
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div className="consultation-call">
      {joinStatus === 'ready' && <ReadyBanner />}
      {joinStatus === 'early' && <EarlyBanner startTime={order.preferredTime} />}
      {joinStatus === 'late' && (
        <>
          <LateBanner
            minutesLate={Math.floor((Date.now() - new Date(order.preferredDate + " " + order.preferredTime).getTime()) / 60_000)}
            minutesRemaining={Math.floor((order.hours * 60) * paymentAdjustment)}
            paymentAdjustment={paymentAdjustment}
          />
          {paymentAdjustment < 0.5 && (
            <div className="ack-required">
              <input
                type="checkbox"
                checked={ackLateJoin}
                onChange={e => setAckLateJoin(e.target.checked)}
              />
              <label>I understand payment will be ₦{Math.floor(order.amount * paymentAdjustment / 100)}</label>
            </div>
          )}
        </>
      )}
      {joinStatus === 'expired' && <ExpiredBanner />}

      <button
        onClick={handleJoinCall}
        disabled={joinStatus === 'early' || joinStatus === 'expired' || (joinStatus === 'late' && paymentAdjustment < 0.5 && !ackLateJoin)}
        className={`join-button ${joinStatus}`}
      >
        Join Consultation
      </button>
    </div>
  );
}
```

### New Component: Late-Join Banners

```typescript
function ReadyBanner() {
  return (
    <div className="banner banner-success">
      ✓ Ready to join! Your consultation starts now.
    </div>
  );
}

function LateBanner({minutesLate, minutesRemaining, paymentAdjustment}: any) {
  return (
    <div className="banner banner-warning">
      <strong>⏰ You're {minutesLate} minutes late.</strong>
      <p>
        {minutesRemaining < 30
          ? `Only ~${minutesRemaining} minutes remain. Your payment will be adjusted.`
          : `You can still join. ${minutesRemaining} minutes remain.`}
      </p>
      <p>
        Adjusted amount: ₦{Math.floor(order.amount * paymentAdjustment / 100)} ({Math.round(paymentAdjustment * 100)}% of booked)
      </p>
    </div>
  );
}

function ExpiredBanner() {
  return (
    <div className="banner banner-error">
      ❌ This consultation has ended. You can no longer join calls for this booking.
    </div>
  );
}
```

---

## Security & Firestore Rules

### New Security Rules

```
// consultationSessions — backend-write only
match /consultationSessions/{orderId} {
  allow read: if isDocOwner(resource.data.userId) || isDocOwner(resource.data.expertId) || isAdmin();
  allow write: if isAdmin();  // Cloud Function only
}

// consultationDisputes — client reads own, backend writes
match /consultationDisputes/{disputeId} {
  allow read: if isDocOwner(resource.data.clientId) || isDocOwner(resource.data.expertId) || isAdmin();
  allow create: if request.auth.uid in [resource.data.clientId, resource.data.expertId];
  allow write: if isAdmin();  // Admin resolves
}
```

---

## Testing Strategy

### Unit Tests (8–10 cases per function)

- **getJoinWindowStatus**: Time boundary cases, timezone handling
- **settleConsultationOrder**: All 4 payment scenarios
- **openConsultationDispute**: Auth, validation, session log attach
- **resolveConsultationDispute**: Refund logic, notification triggers

### Integration Tests (E2E flows)

- [ ] Client joins on-time → token issued, full payment
- [ ] Client joins 10 min late → token issued, no adjustment
- [ ] Client joins 25 min late → token issued, payment adjusted
- [ ] Client joins after session end → rejected gracefully
- [ ] Session log created, metrics computed
- [ ] Dispute opened, resolved, refund processed
- [ ] Provider receives settled amount within 2 hours

### Performance Tests

- Token mint < 200 ms
- Settlement calculation < 1 s
- Dispute list query < 2 s

### Observability & Monitoring

- Log all token mints with `joinWindowStatus`
- Log all settlements with `reason` + `factor`
- Alert if dispute rate > 5% of late-join consultations
- Alert if refund rate > 10% of all consultations

---

## Deployment & Rollout

### Pre-deployment Checklist

- [ ] Security rules reviewed by ops
- [ ] All functions tested locally + staging
- [ ] Settlement math validated by finance
- [ ] Messaging copy reviewed by product
- [ ] Admin dispute UI tested
- [ ] Firestore indexes created for queries
- [ ] Monitoring dashboards set up

### Gradual Rollout

1. **Messaging Phase (1 week):** Show time windows, no token blocking
2. **Gating Phase (1 week):** Enable time window checks, observe error rates
3. **Settlement Phase (1 week):** Calculate and apply adjustments, surface in UI
4. **Dispute Phase (1 week):** Open dispute form, admin resolution
5. **GA (Week 4+):** All features live, monitor metrics

---

## Appendix: Timezone Handling

All timestamps **internally stored as UTC**; displayed as **Africa/Lagos** (Nigeria timezone) for consistency across the user base.

```typescript
// Convert user input (preferredTime "2:00 PM") + date to UTC
function toWatInstant(preferredDate: string, preferredTime: string): Date {
  const lagosFormatter = new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'
  });
  // Parse date + time in Lagos tz, convert to UTC
  // ...
}

// Display timestamp in Lagos time for user
function formatForLagos(ts: number): string {
  const date = new Date(ts);
  return date.toLocaleString('en-NG', {
    timeZone: 'Africa/Lagos',
    dateStyle: 'medium',
    timeStyle: 'short'
  });
}
```

---

**Document Version:** 1.0  
**Last Updated:** 2026-09-28  
**Next Review:** Upon implementation of Phase 1

