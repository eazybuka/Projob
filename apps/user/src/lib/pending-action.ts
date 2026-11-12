/**
 * An action a guest started before being asked to sign in (add to cart, save
 * an item). It is kept in sessionStorage so it survives the trip through the
 * sign-in page and a Google redirect, and is finished once the account loads.
 */
export type PendingActionType = "cart-add" | "wishlist-add";

interface StoredAction {
    type: PendingActionType;
    payload: unknown;
    savedAt: number;
}

const KEY = "eb.pendingAction";
/** Older than this, the visitor has moved on; drop it rather than surprise them. */
const MAX_AGE_MS = 30 * 60 * 1000;

export function savePendingAction(type: PendingActionType, payload: unknown): void {
    try {
        const action: StoredAction = { type, payload, savedAt: Date.now() };
        sessionStorage.setItem(KEY, JSON.stringify(action));
    } catch (err) {
        console.warn("Could not remember the pending action:", err);
    }
}

/** Return and clear the pending action if it is of `type` and still fresh. */
export function takePendingAction<T>(type: PendingActionType): T | null {
    try {
        const raw = sessionStorage.getItem(KEY);
        if (!raw) return null;
        const action = JSON.parse(raw) as StoredAction;
        if (action.type !== type) return null;
        sessionStorage.removeItem(KEY);
        if (Date.now() - action.savedAt > MAX_AGE_MS) return null;
        return action.payload as T;
    } catch {
        return null;
    }
}

/** Forget any pending action (e.g. the visitor closed the sign-in prompt). */
export function clearPendingAction(): void {
    try {
        sessionStorage.removeItem(KEY);
    } catch {
        // Storage unavailable: nothing was saved either.
    }
}
