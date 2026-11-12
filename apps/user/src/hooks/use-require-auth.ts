import { useCallback } from "react";
import { useAuth } from "@/context/auth-context";
import { useAuthPrompt } from "@/context/auth-prompt-context";

/**
 * Guard for actions that need an account. Returns `true` when signed in;
 * otherwise opens the sign-in prompt and returns `false`.
 *
 *   const requireAuth = useRequireAuth();
 *   const onBuy = () => { if (!requireAuth("buy tickets")) return; ... };
 */
export function useRequireAuth() {
    const { user } = useAuth();
    const { promptSignIn } = useAuthPrompt();

    return useCallback(
        (reason?: string): boolean => {
            if (user) return true;
            promptSignIn({ reason });
            return false;
        },
        [user, promptSignIn]
    );
}
