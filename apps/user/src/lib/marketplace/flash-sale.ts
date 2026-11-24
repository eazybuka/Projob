// Flash sales on the user app (spec 0009). The server decides the price at
// checkout (functions/src/payments/flash-sales.ts, isSaleLive/saleUnitPrice);
// these mirror its rule so cards, the product page and checkout show the same
// number. Keep them in step.
import type { Product, ProductFlashSale } from "@easybuka/shared";

type TimeLike = { toMillis: () => number } | number | null | undefined;

export const toMs = (t: TimeLike): number =>
    typeof t === "number" ? t : t && typeof t.toMillis === "function" ? t.toMillis() : 0;

export type SalePhase = "upcoming" | "live" | "over";

/** Where a sale is in its life at `now`. */
export function salePhase(sale: Pick<ProductFlashSale, "startsAt" | "endsAt"> | null | undefined, now: number): SalePhase {
    if (!sale) return "over";
    if (now < toMs(sale.startsAt)) return "upcoming";
    return now < toMs(sale.endsAt) ? "live" : "over";
}

/** The product's sale while it is live, else null. Products with options have no sale price. */
export function liveSale(product: Pick<Product, "flashSale" | "hasVariants"> | null | undefined, now: number): ProductFlashSale | null {
    const sale = product?.flashSale;
    if (!sale || product?.hasVariants) return null;
    return salePhase(sale, now) === "live" ? sale : null;
}

/** What one unit costs right now: the sale price while the sale is live. */
export function effectivePrice(product: Pick<Product, "price" | "flashSale" | "hasVariants">, now: number): number {
    return liveSale(product, now)?.salePrice ?? Number(product.price || 0);
}

/** "2d 03:04:05" / "03:04:05" for a countdown. */
export function formatCountdown(msLeft: number): string {
    const total = Math.max(0, Math.floor(msLeft / 1000));
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d ? `${d}d ` : ""}${pad(h)}:${pad(m)}:${pad(s)}`;
}

/** Percent of a sale's units sold, 0–100. */
export function percentSold(sold: number, quantity: number): number {
    if (!(quantity > 0)) return 0;
    return Math.min(100, Math.max(0, Math.round((sold / quantity) * 100)));
}
