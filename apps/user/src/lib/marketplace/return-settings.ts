import { useEffect, useState } from "react";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase";
import { type ReturnSettingsView, DEFAULT_RETURN_SETTINGS_VIEW } from "@easybuka/shared";

/** platform_settings/returns over the defaults (public read; the server's parseReturnSettings decides). */
export function useReturnSettings(): ReturnSettingsView {
    const [settings, setSettings] = useState<ReturnSettingsView>(DEFAULT_RETURN_SETTINGS_VIEW);
    useEffect(() => {
        let live = true;
        getDoc(doc(db, "platform_settings", "returns"))
            .then((snap) => live && setSettings((s) => ({ ...s, ...(snap.data() || {}) })))
            .catch((err) => console.warn("Could not load return settings:", err));
        return () => {
            live = false;
        };
    }, []);
    return settings;
}

/**
 * The product page's returns line (spec 0009 returns window), or null when returns are off.
 * @param product Its returnable flag and category.
 * @param s The return settings.
 */
export function returnsPromise(product: { returnable?: boolean; categoryId?: string }, s: ReturnSettingsView): { title: string; body: string } | null {
    if (!s.windowDays) return null;
    const changeOfMind = s.changeOfMindAllowed && product.returnable !== false && !(product.categoryId && s.nonReturnableCategoryIds.includes(product.categoryId));
    return {
        title: `${s.windowDays}-day returns.`,
        body: changeOfMind
            ? "Faulty, wrong or not as described: a full refund. Changed your mind: the item price back."
            : "If it's faulty, wrong or not as described, you get a full refund.",
    };
}
