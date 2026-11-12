// Product search on the server's word index (products.searchTerms, kept by the
// onProductIndexed Cloud Function): Firestore returns only products with a
// word starting with what was typed, instead of the app downloading the whole
// catalogue and filtering it. The word rules mirror
// functions/src/shared/indexing.ts; keep the two in step.
import { collection, getDocs, limit, query, where, type QueryConstraint } from "firebase/firestore";
import type { Product } from "@easybuka/shared";
import { db } from "@/config/firebase";

const MIN_TERM = 2;
const MAX_TERM = 15;
export const SELLABLE = ["active", "out_of_stock"];

/** Lowercase words, accents removed, split on anything that isn't a letter or digit. */
export function searchWords(text: string): string[] {
    return String(text || "")
        .normalize("NFD").replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter((w) => w.length >= MIN_TERM);
}

/** The word to query by: the longest typed word (most selective), cut to the indexed length. */
export function productQueryTerm(typed: string): string | null {
    const words = searchWords(typed);
    if (!words.length) return null;
    return [...words].sort((a, b) => b.length - a.length)[0].slice(0, MAX_TERM);
}

/**
 * Products on sale matching typed text and/or a category, at most `max`.
 * With text, only products containing a word that starts with the longest
 * typed word come back; the caller filters further (other words, category, price…).
 */
export async function fetchProducts(opts: { text?: string; categoryId?: string; max?: number }): Promise<Product[]> {
    const term = opts.text ? productQueryTerm(opts.text) : null;
    const constraints: QueryConstraint[] = [where("status", "in", SELLABLE)];
    if (term) constraints.push(where("searchTerms", "array-contains", term));
    // With a text term the category is filtered by the caller (keeps to one index).
    else if (opts.categoryId && opts.categoryId !== "all") constraints.push(where("categoryId", "==", opts.categoryId));
    constraints.push(limit(opts.max ?? 100));
    const snap = await getDocs(query(collection(db, "products"), ...constraints));
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }));
}
