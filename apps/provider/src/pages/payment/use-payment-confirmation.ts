import { useCallback, useEffect, useRef, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { db, functions } from "@/config/firebase.ts";

/**
 * Confirms a Paystack payment after the redirect back to the app.
 *
 * The page must never call a payment failed just because one request failed:
 * the customer may already be charged, and the webhook (or the 30-minute
 * reconciler) fulfils the payment on its own. So two things race here:
 *  - a live listener on payments/{reference}, which the backend updates
 *    whichever path fulfils it first;
 *  - the purpose's verify callable, retried with backoff and again when the
 *    browser comes back online.
 * Only a final answer from the backend (success, failed/abandoned/reversed,
 * flagged) or a request the server rejects outright settles the outcome.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type PaymentResult = Record<string, any>;

export type ConfirmationState =
    | { phase: "confirming" }
    | { phase: "slow" }
    | { phase: "success"; result: PaymentResult }
    | { phase: "failed"; message: string }
    | { phase: "review"; message: string };

const RETRY_DELAYS_MS = [0, 3000, 5000, 8000, 13000, 20000];
export const SLOW_AFTER_MS = 45_000;

// Callable errors that retrying can't fix: a bad or someone else's reference.
const FINAL_ERROR_CODES = new Set([
    "functions/invalid-argument",
    "functions/permission-denied",
    "functions/not-found",
    "functions/unauthenticated",
]);

// Mirrors NOT_PAID_FINAL in functions/src/payments/fulfillment.ts.
const NOT_PAID_MESSAGES: Record<string, string> = {
    failed: "The payment didn't go through, so you haven't been charged.",
    abandoned: "The payment wasn't completed, so you haven't been charged.",
    reversed: "Your bank reversed this payment.",
};

const REVIEW_MESSAGE =
    "We received your payment but couldn't complete it automatically. Our team has been alerted and will sort it out, so please don't pay again.";

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function usePaymentConfirmation(reference: string | null, verifyFnName: string | null, enabled: boolean) {
    const [state, setState] = useState<ConfirmationState>({ phase: "confirming" });
    const [online, setOnline] = useState(() => navigator.onLine);
    const [attempt, setAttempt] = useState(0);
    const settled = useRef(false);
    // Bumped to cancel whichever retry loop is running.
    const round = useRef(0);

    const settle = useCallback((next: ConfirmationState) => {
        if (settled.current) return;
        settled.current = true;
        round.current++;
        setState(next);
    }, []);

    const verifyLoop = useCallback(async () => {
        if (!reference || !verifyFnName || settled.current) return;
        const myRound = ++round.current;
        const verify = httpsCallable<{ reference: string }, PaymentResult>(functions, verifyFnName);
        for (const delay of RETRY_DELAYS_MS) {
            if (delay) await wait(delay);
            if (round.current !== myRound || settled.current) return;
            // Offline: the "online" listener starts a fresh loop on reconnect.
            if (!navigator.onLine) return;
            try {
                const { data } = await verify({ reference });
                if (data?.success) {
                    settle({ phase: "success", result: data });
                    return;
                }
            } catch (err) {
                const { code, message } = err as { code?: string; message?: string };
                if (code && FINAL_ERROR_CODES.has(code)) {
                    settle({ phase: "failed", message: message || "We couldn't find this payment." });
                    return;
                }
                // Dropped connection, cold start or Paystack still processing: try again.
            }
        }
    }, [reference, verifyFnName, settle]);

    const checkAgain = useCallback(() => {
        if (settled.current) return;
        setState({ phase: "confirming" });
        setAttempt((a) => a + 1);
        void verifyLoop();
    }, [verifyLoop]);

    useEffect(() => {
        if (!enabled || !reference) return;

        const unsubscribe = onSnapshot(
            doc(db, "payments", reference),
            (snap) => {
                const payment = snap.data();
                if (!payment) return;
                if (payment.status === "success" && payment.fulfillment?.result) {
                    settle({ phase: "success", result: payment.fulfillment.result });
                } else if (payment.status === "flagged") {
                    settle({ phase: "review", message: REVIEW_MESSAGE });
                } else if (NOT_PAID_MESSAGES[payment.status]) {
                    settle({ phase: "failed", message: NOT_PAID_MESSAGES[payment.status] });
                }
            },
            // Rules or network: the verify calls still cover us.
            () => {}
        );

        const handleOnline = () => {
            setOnline(true);
            if (!settled.current) void verifyLoop();
        };
        const handleOffline = () => setOnline(false);
        window.addEventListener("online", handleOnline);
        window.addEventListener("offline", handleOffline);

        void verifyLoop();

        return () => {
            unsubscribe();
            // A counter, not a DOM ref: bumping the live value is the point.
            // eslint-disable-next-line react-hooks/exhaustive-deps
            round.current++;
            window.removeEventListener("online", handleOnline);
            window.removeEventListener("offline", handleOffline);
        };
    }, [enabled, reference, settle, verifyLoop]);

    // Past SLOW_AFTER_MS, tell the customer what's going on instead of spinning forever.
    useEffect(() => {
        if (!enabled || !reference) return;
        const timer = setTimeout(
            () => setState((s) => (s.phase === "confirming" ? { phase: "slow" } : s)),
            SLOW_AFTER_MS
        );
        return () => clearTimeout(timer);
    }, [enabled, reference, attempt]);

    return { state, online, checkAgain };
}
