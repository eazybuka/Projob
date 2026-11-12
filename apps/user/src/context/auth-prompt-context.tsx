import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ShieldCheck, Sparkles, Wallet } from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/auth/BrandLogo";
import { returnStateFor, SIGN_IN_PATH, SIGN_UP_PATH } from "@/lib/return-to";
import { clearPendingAction } from "@/lib/pending-action";

export interface AuthPromptOptions {
    /** What the visitor was trying to do, finishing "Sign in to …", e.g. "buy tickets". */
    reason?: string;
}

interface AuthPromptContextType {
    promptSignIn: (options?: AuthPromptOptions) => void;
}

const AuthPromptContext = createContext<AuthPromptContextType | undefined>(undefined);

const PERKS = [
    { icon: Sparkles, text: "Free to join, takes under a minute" },
    { icon: Wallet, text: "Track orders, tickets and courses in one place" },
    { icon: ShieldCheck, text: "Secure payments and verified sellers" },
];

/**
 * Lets guests browse the app and asks them to sign in only when they act
 * (add to cart, buy a ticket, enrol, book, message). Must sit inside the
 * Router: the buttons send the visitor to the sign-in/sign-up pages with the
 * current page as `state.from`, so they come straight back here afterwards.
 */
export function AuthPromptProvider({ children }: { children: ReactNode }) {
    const navigate = useNavigate();
    const location = useLocation();
    const [open, setOpen] = useState(false);
    const [reason, setReason] = useState<string | undefined>();

    const promptSignIn = useCallback((options?: AuthPromptOptions) => {
        setReason(options?.reason);
        setOpen(true);
    }, []);

    const go = (path: string) => {
        setOpen(false);
        navigate(path, { state: returnStateFor(location) });
    };

    const onOpenChange = (next: boolean) => {
        setOpen(next);
        // Dismissed without signing in: don't replay the action on a later sign-in.
        if (!next) clearPendingAction();
    };

    const value = useMemo(() => ({ promptSignIn }), [promptSignIn]);

    return (
        <AuthPromptContext.Provider value={value}>
            {children}
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="sm:max-w-md rounded-2xl p-6 sm:p-8">
                    <DialogHeader className="items-center text-center space-y-3">
                        <BrandLogo variant="portal" size="md" />
                        <DialogTitle className="text-xl font-extrabold text-gray-900">
                            {reason ? `Sign in to ${reason}` : "Sign in to continue"}
                        </DialogTitle>
                        <DialogDescription className="text-sm text-gray-500">
                            Create a free account or sign in. We'll bring you right back here.
                        </DialogDescription>
                    </DialogHeader>

                    <ul className="space-y-2.5 my-2">
                        {PERKS.map(({ icon: Icon, text }) => (
                            <li key={text} className="flex items-center gap-3 text-sm text-gray-700">
                                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-amber-50 text-amber-700">
                                    <Icon className="h-4 w-4" />
                                </span>
                                {text}
                            </li>
                        ))}
                    </ul>

                    <div className="flex flex-col gap-2.5">
                        <Button
                            onClick={() => go(SIGN_UP_PATH)}
                            className="h-11 w-full rounded-xl bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 font-bold cursor-pointer"
                        >
                            Create free account
                        </Button>
                        <Button
                            variant="outline"
                            onClick={() => go(SIGN_IN_PATH)}
                            className="h-11 w-full rounded-xl font-bold cursor-pointer"
                        >
                            I already have an account
                        </Button>
                    </div>
                </DialogContent>
            </Dialog>
        </AuthPromptContext.Provider>
    );
}

// The hook lives beside its provider, like the other contexts here.
// eslint-disable-next-line react-refresh/only-export-components
export function useAuthPrompt(): AuthPromptContextType {
    const ctx = useContext(AuthPromptContext);
    if (!ctx) throw new Error("useAuthPrompt must be used within an AuthPromptProvider");
    return ctx;
}
