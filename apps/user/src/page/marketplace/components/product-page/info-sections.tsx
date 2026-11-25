import { useState } from "react";
import { BadgeCheck, ChevronDown, Clock, KeyRound, Lock, MapPin, MessageSquare, RotateCcw, Star, Truck } from "lucide-react";
import { formatDay, type Product, type SellerShippingQuote, type SellerStats } from "@easybuka/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EazyBukaGuarantee } from "@/components/marketplace/eazybuka-guarantee";
import { arrivalWindow, formatSold, shipByPromise } from "@/lib/marketplace/product-page";
import { returnsPromise, useReturnSettings } from "@/lib/marketplace/return-settings";

const naira = (n: number) => `₦${Math.round(n).toLocaleString("en-NG")}`;

interface DeliveryStripProps {
    product: Product;
    /** This seller's quote to the buyer's saved address, if we have one. */
    quote: SellerShippingQuote | null;
    loading: boolean;
    stateName: string | null;
    handlingDays: number | null;
    now: number;
}

/**
 * When it arrives and what delivery costs, then the protections that are real today:
 * money held until delivery, the delivery PIN, and a refund if it doesn't ship on time
 * (the order lifecycle), and the returns window when the admin has it on.
 */
export function DeliveryStrip({ product, quote, loading, stateName, handlingDays, now }: DeliveryStripProps) {
    const free = product.shipping?.freeShipping;
    const available = quote && quote.available ? quote : null;
    const window = available ? arrivalWindow(now, handlingDays, available.etaMinDays, available.etaMaxDays) : null;
    const shipBy = shipByPromise(now, handlingDays);
    const returns = returnsPromise(product, useReturnSettings());

    let arrives: string;
    if (quote && !quote.available) arrives = `Doesn't deliver to ${stateName || "your state"}${product.shipping?.pickupAvailable ? "; pickup available" : ""}`;
    else if (window && stateName) arrives = `Arrives ${formatDay(window.from)}${window.to !== window.from ? ` – ${formatDay(window.to)}` : ""} to ${stateName}`;
    else if (loading) arrives = "Working out delivery…";
    else if (!stateName) arrives = "Add your address at checkout to see delivery dates";
    else arrives = "Delivery date shown at checkout";

    let fee: string | null = null;
    if (free) fee = "Free delivery";
    else if (available) {
        fee = available.fee === 0 ? "Free delivery" : `${naira(available.fee)} delivery`;
        if (available.freeAbove && available.fee > 0) fee += ` · free on orders over ${naira(available.freeAbove)} from this seller`;
    }

    return (
        <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 text-xs">
            <div className="flex items-start gap-2.5 p-3">
                <Truck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <div>
                    <p className="font-bold text-gray-900">{arrives}</p>
                    {fee && <p className="text-gray-600">{fee}</p>}
                    {product.shipping?.pickupAvailable && <p className="text-gray-500">Or collect from the seller{product.location?.city ? ` in ${product.location.city}` : ""}</p>}
                </div>
            </div>
            <div className="flex items-start gap-2.5 p-3">
                <Clock className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-gray-700">
                    <span className="font-bold text-gray-900">Refund if it doesn't ship by {formatDay(shipBy)}.</span> You can cancel for your money back if the
                    seller is late.
                </p>
            </div>
            <div className="flex items-start gap-2.5 p-3">
                <Lock className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-gray-700">
                    <span className="font-bold text-gray-900">Paid only on delivery.</span> EazyBuka holds your money until you have the item.
                </p>
            </div>
            {returns && (
                <div className="flex items-start gap-2.5 p-3">
                    <RotateCcw className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <p className="text-gray-700">
                        <span className="font-bold text-gray-900">{returns.title}</span> {returns.body}
                    </p>
                </div>
            )}
            <div className="flex items-start gap-2.5 p-3">
                <KeyRound className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                <p className="text-gray-700">
                    <span className="font-bold text-gray-900">Delivery PIN.</span> Give it to the seller only when the item is in your hands.
                </p>
            </div>
            <div className="p-3">
                <EazyBukaGuarantee variant="compact" />
            </div>
        </div>
    );
}

interface SellerCardProps {
    product: Product;
    stats: SellerStats | null;
    chatting: boolean;
    onVisit: () => void;
    onChat: () => void;
}

/** The seller: verified badge, rating, items sold, shipping speed and on-time rate (seller_stats). */
export function SellerCard({ product, stats, chatting, onVisit, onChat }: SellerCardProps) {
    const sold = formatSold(stats?.itemsSold);
    const enough = (stats?.orders || 0) >= 3;
    const facts: string[] = [];
    if (stats?.rating) facts.push(`★ ${stats.rating.toFixed(1)} (${stats.ratingCount})`);
    if (sold) facts.push(sold.replace(" sold", " items sold"));
    if (enough && stats?.usualShipDays) facts.push(`Usually ships in ${stats.usualShipDays} ${stats.usualShipDays === 1 ? "day" : "days"}`);
    if (enough && stats?.onTimeRate !== null && stats?.onTimeRate !== undefined) facts.push(`${stats.onTimeRate}% on time`);

    return (
        <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
            <div className="flex items-center gap-3">
                <img
                    src={product.providerProfileImage || `https://ui-avatars.com/api/?name=${encodeURIComponent(product.providerName)}&background=FFDB58&color=000&bold=true`}
                    alt=""
                    className="w-12 h-12 rounded-full object-cover border-2 border-amber-300 shrink-0"
                />
                <div className="min-w-0 flex-1">
                    <p className="font-extrabold text-sm text-gray-950 truncate flex items-center gap-1.5">
                        {product.providerName}
                        {product.providerVerified && <BadgeCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-label="Verified seller" />}
                    </p>
                    <p className="text-[11px] text-gray-500">{product.providerVerified ? "Verified seller" : "Seller"}</p>
                </div>
            </div>
            {facts.length > 0 && (
                <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-600">
                    {facts.map((f) => (
                        <li key={f} className="flex items-center gap-1">
                            {f.startsWith("★") ? <Star className="w-3 h-3 text-amber-400 fill-amber-400" /> : null}
                            {f.replace(/^★ /, "")}
                        </li>
                    ))}
                </ul>
            )}
            {product.location?.city && (
                <p className="flex items-center gap-1.5 text-[11px] text-gray-500">
                    <MapPin className="w-3.5 h-3.5" /> {product.location.city}, {product.location.state}
                </p>
            )}
            <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={onVisit} className="flex-1 rounded-xl text-xs font-bold border-slate-200">
                    Visit store
                </Button>
                <Button size="sm" onClick={onChat} disabled={chatting} className="flex-1 rounded-xl text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-950 border border-amber-300">
                    <MessageSquare className="w-3.5 h-3.5 mr-1" />
                    {chatting ? "Connecting…" : "Chat"}
                </Button>
            </div>
        </div>
    );
}

/** Specifications table, then the description behind "See more", then tags. */
export function ItemDetails({ product }: { product: Product }) {
    const [open, setOpen] = useState(false);
    const specs = (product.attributes || []).filter((a) => a?.name && a?.value);
    const rows = [
        ...(product.brand ? [{ name: "Brand", value: product.brand }] : []),
        { name: "Condition", value: product.condition.replace(/_/g, " ") },
        ...specs.filter((s) => !(product.brand && s.name.toLowerCase() === "brand")),
    ];
    const long = (product.description || "").length > 320;
    return (
        <section className="space-y-4" aria-labelledby="item-details">
            <h2 id="item-details" className="font-black text-base text-gray-950">Item details</h2>
            <table className="w-full text-xs border border-slate-200 rounded-2xl overflow-hidden">
                <tbody>
                    {rows.map((r, i) => (
                        <tr key={`${r.name}-${i}`} className="odd:bg-slate-50">
                            <th scope="row" className="text-left font-bold text-gray-600 px-3 py-2 w-2/5 align-top capitalize">{r.name}</th>
                            <td className="px-3 py-2 text-gray-900">{r.value}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            <div className="space-y-2">
                <p className={`text-sm text-gray-700 leading-relaxed whitespace-pre-line ${long && !open ? "line-clamp-5" : ""}`}>{product.description}</p>
                {long && (
                    <button type="button" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline cursor-pointer">
                        {open ? "See less" : "See more"}
                        <ChevronDown className={`w-3.5 h-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
                    </button>
                )}
            </div>
            {product.tags && product.tags.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                    {product.tags.map((t) => (
                        <Badge key={t} variant="outline" className="text-[10px] text-gray-600 bg-slate-50">#{t}</Badge>
                    ))}
                </div>
            )}
        </section>
    );
}
