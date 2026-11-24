// Product page rows: "Similar items", "More from this store" and "Recently
// viewed". Only products on sale (SELLABLE) are shown; the ranking is pure so
// it can be tested without Firestore.
import { collection, documentId, getDocs, limit, query, where } from "firebase/firestore";
import type { Product } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { SELLABLE } from "@/lib/search/product-search";

export const ROW_SIZE = 8;

const toProduct = (d: { id: string; data: () => unknown }) => ({ id: d.id, ...(d.data() as Omit<Product, "id">) }) as Product;

const lower = (tags: unknown): string[] => (Array.isArray(tags) ? tags.map((t) => String(t).toLowerCase()) : []);

/**
 * Order candidates by how alike they are to `base`: same subcategory first,
 * then the most shared tags, then the same brand, then rating and sales.
 * Drops `base` itself, products from `excludeIds` and duplicates.
 */
export function rankSimilar(base: Product, candidates: Product[], excludeIds: string[] = [], max = ROW_SIZE): Product[] {
    const skip = new Set([base.id, ...excludeIds]);
    const baseTags = new Set(lower(base.tags));
    const brand = base.brand?.trim().toLowerCase();
    const score = (p: Product) => {
        let s = 0;
        if (base.subcategoryId && p.subcategoryId === base.subcategoryId) s += 100;
        if (p.categoryId === base.categoryId) s += 20;
        s += 10 * lower(p.tags).filter((t) => baseTags.has(t)).length;
        if (brand && p.brand?.trim().toLowerCase() === brand) s += 5;
        return s;
    };
    const seen = new Set<string>();
    return candidates
        .filter((p) => {
            if (!p?.id || skip.has(p.id) || seen.has(p.id) || !SELLABLE.includes(p.status)) return false;
            seen.add(p.id);
            return true;
        })
        .map((p) => ({ p, s: score(p) }))
        .sort((a, b) => b.s - a.s || (b.p.rating || 0) - (a.p.rating || 0) || (b.p.soldCount || 0) - (a.p.soldCount || 0))
        .slice(0, max)
        .map(({ p }) => p);
}

/** Put products in the order of `ids`, dropping any not found or not on sale. */
export function inIdOrder(ids: string[], products: Product[]): Product[] {
    const byId = new Map(products.map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is Product => !!p && SELLABLE.includes(p.status));
}

async function sellableWhere(field: string, value: string, max: number): Promise<Product[]> {
    const snap = await getDocs(
        query(collection(db, "products"), where(field, "==", value), where("status", "in", SELLABLE), limit(max))
    );
    return snap.docs.map(toProduct);
}

/** Products like `base`: same subcategory, topped up from its category. */
export async function fetchSimilar(base: Product): Promise<Product[]> {
    const fromSub = base.subcategoryId ? await sellableWhere("subcategoryId", base.subcategoryId, 24) : [];
    const fromCat = fromSub.length < ROW_SIZE + 1 && base.categoryId ? await sellableWhere("categoryId", base.categoryId, 24) : [];
    return rankSimilar(base, [...fromSub, ...fromCat]);
}

/** Other products on sale from the same seller. */
export async function fetchFromStore(base: Product): Promise<Product[]> {
    if (!base.providerId) return [];
    const list = await sellableWhere("providerId", base.providerId, ROW_SIZE + 1);
    return list.filter((p) => p.id !== base.id).slice(0, ROW_SIZE);
}

/** The given products (at most 30, Firestore's "in" limit), in the given order. */
export async function fetchByIds(ids: string[]): Promise<Product[]> {
    const wanted = ids.slice(0, 30);
    if (!wanted.length) return [];
    const snap = await getDocs(query(collection(db, "products"), where(documentId(), "in", wanted)));
    return inIdOrder(wanted, snap.docs.map(toProduct));
}
