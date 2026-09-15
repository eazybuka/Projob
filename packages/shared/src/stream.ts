/**
 * Stream Video call contract — the single source of truth shared by BOTH
 * EasyBuka apps (provider + user). For a consultation call, both sides must
 * join the exact same Stream call, so the call type and id scheme live here.
 * If this changes, it changes for both apps at once (that's the whole point).
 *
 * Contract: Stream call type "default", id `consult-<requestId>`, where
 * requestId is the shared consultation request id carried on the order.
 */
export const CALL_TYPE = "default" as const;

/** Stream call id for a consultation, keyed by the shared requestId. */
export function callIdFor(requestId: string): string {
    return `consult-${requestId}`;
}
