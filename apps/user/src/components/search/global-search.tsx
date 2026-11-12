import { useDeferredValue, useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
    ArrowRight,
    CalendarDays,
    GraduationCap,
    LayoutGrid,
    Loader2,
    Package,
    Search,
    Store,
    Video,
    X,
    Zap,
    type LucideIcon,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { searchProductDocs, useSearchIndex } from "@/hooks/use-search-index";
import {
    closeGlobalSearch,
    openGlobalSearch,
    readRecentSearches,
    rememberSearch,
    useGlobalSearch,
    writeRecentSearches,
    type RecentItem,
} from "@/hooks/use-global-search";
import { groupHits, search, tokenize, type SearchDoc, type SearchHit, type SearchKind } from "@/lib/search/search-engine";

const KIND_META: Record<SearchKind, { label: string; plural: string; icon: LucideIcon; tint: string; round?: boolean }> = {
    product: { label: "Product", plural: "Products", icon: Package, tint: "bg-orange-50 text-orange-600" },
    store: { label: "Store", plural: "Stores", icon: Store, tint: "bg-amber-50 text-amber-700", round: true },
    category: { label: "Category", plural: "Categories", icon: LayoutGrid, tint: "bg-slate-100 text-slate-700" },
    event: { label: "Event", plural: "Events", icon: CalendarDays, tint: "bg-violet-50 text-violet-600" },
    course: { label: "Course", plural: "Courses", icon: GraduationCap, tint: "bg-sky-50 text-sky-600" },
    consultation: { label: "Consultation", plural: "Consultations", icon: Video, tint: "bg-emerald-50 text-emerald-600" },
    page: { label: "Shortcut", plural: "Shortcuts", icon: Zap, tint: "bg-gray-100 text-gray-700" },
};

const FILTERS: (SearchKind | "all")[] = ["all", "product", "store", "event", "course", "consultation", "category", "page"];

const BROWSE = [
    { title: "Marketplace", href: "/marketplace", tone: "from-amber-300 to-[#FFDB58]", icon: Package },
    { title: "Events", href: "/events", tone: "from-violet-300 to-violet-200", icon: CalendarDays },
    { title: "Courses", href: "/courses", tone: "from-sky-300 to-sky-200", icon: GraduationCap },
    { title: "Consultations", href: "/field-experts", tone: "from-emerald-300 to-emerald-200", icon: Video },
];

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Bold the parts of `text` that match the query words. */
function Highlight({ text, words }: { text: string; words: string[] }) {
    const usable = words.filter((w) => w.length >= 2).map(escapeRegExp);
    if (usable.length === 0) return <>{text}</>;
    const parts = text.split(new RegExp(`(${usable.join("|")})`, "ig"));
    return (
        <>
            {parts.map((part, i) =>
                i % 2 === 1 ? (
                    <mark key={i} className="bg-transparent font-bold text-gray-950">
                        {part}
                    </mark>
                ) : (
                    part
                )
            )}
        </>
    );
}

function Thumb({ item, size = "h-11 w-11" }: { item: RecentItem; size?: string }) {
    const meta = KIND_META[item.kind];
    const shape = meta.round ? "rounded-full" : "rounded-lg";
    const [failed, setFailed] = useState(false);
    if (item.image && !failed) {
        return (
            <img
                src={item.image}
                alt=""
                loading="lazy"
                onError={() => setFailed(true)}
                className={`${size} ${shape} shrink-0 bg-gray-100 object-cover`}
            />
        );
    }
    return (
        <span className={`${size} ${shape} ${meta.tint} flex shrink-0 items-center justify-center`}>
            <meta.icon className="h-5 w-5" aria-hidden />
        </span>
    );
}

interface RowProps {
    item: RecentItem;
    words: string[];
    index: number;
    active: boolean;
    onOpen: () => void;
    onHover: () => void;
    trailing?: ReactNode;
}

function ResultRow({ item, words, index, active, onOpen, onHover, trailing }: RowProps) {
    return (
        <li
            id={`global-search-option-${index}`}
            role="option"
            aria-selected={active}
            onMouseMove={onHover}
            className={`group flex items-center gap-1 rounded-xl px-2 py-2 ${active ? "bg-amber-50" : ""}`}
        >
            <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left cursor-pointer">
                <Thumb item={item} />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-gray-800">
                        <Highlight text={item.title} words={words} />
                    </span>
                    <span className="block truncate text-xs text-gray-500">
                        {KIND_META[item.kind].label}
                        {item.subtitle ? ` · ${item.subtitle}` : ""}
                    </span>
                </span>
            </button>
            {trailing}
        </li>
    );
}

function TopResult({ hit, index, active, onOpen, onHover }: Omit<RowProps, "item" | "words" | "trailing"> & { hit: SearchHit }) {
    return (
        <li id={`global-search-option-${index}`} role="option" aria-selected={active} onMouseMove={onHover}>
            <button
                type="button"
                onClick={onOpen}
                className={`flex w-full items-center gap-4 rounded-2xl p-3 text-left transition cursor-pointer ${
                    active ? "bg-amber-50 ring-1 ring-amber-200" : "bg-gray-50"
                }`}
            >
                <Thumb item={hit} size="h-16 w-16 sm:h-20 sm:w-20" />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold text-gray-950 sm:text-xl">{hit.title}</span>
                    {hit.subtitle && <span className="block truncate text-sm text-gray-500">{hit.subtitle}</span>}
                    <span className="mt-1.5 inline-flex rounded-full bg-gray-900 px-2 py-0.5 text-[11px] font-semibold text-white">
                        {KIND_META[hit.kind].label}
                    </span>
                </span>
            </button>
        </li>
    );
}

/**
 * App-wide search, opened from the header, the dashboard or Ctrl/⌘ K. One box
 * finds products, stores, events, courses, consultations and app pages, with a
 * Spotify-style top result, filter chips and typo-tolerant ranking.
 */
export function GlobalSearch() {
    const navigate = useNavigate();
    const { open, initialQuery } = useGlobalSearch();
    const [queryText, setQueryText] = useState("");
    const [filter, setFilter] = useState<SearchKind | "all">("all");
    const [active, setActive] = useState(0);
    const [recent, setRecent] = useState<RecentItem[]>([]);
    const { docs, loading } = useSearchIndex(open);
    const deferredQuery = useDeferredValue(queryText);

    // Fresh state each time the window opens.
    useEffect(() => {
        if (!open) return;
        setQueryText(initialQuery);
        setFilter("all");
        setActive(0);
        setRecent(readRecentSearches());
    }, [open, initialQuery]);

    // Ctrl/⌘ K anywhere, or "/" when not already typing.
    useEffect(() => {
        const onKey = (e: globalThis.KeyboardEvent) => {
            const target = e.target as HTMLElement | null;
            const typing = !!target && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));
            const shortcut = (e.key === "k" || e.key === "K") && (e.metaKey || e.ctrlKey);
            const slash = e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey;
            if (shortcut || slash) {
                e.preventDefault();
                openGlobalSearch();
            }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, []);

    const words = useMemo(() => tokenize(deferredQuery), [deferredQuery]);
    const hasQuery = words.length > 0;

    // Products from the server's word index for what's typed (300 ms after typing stops),
    // merged with the preloaded index so products outside the sample are found too.
    const [remoteProducts, setRemoteProducts] = useState<{ query: string; docs: SearchDoc[] }>({ query: "", docs: [] });
    useEffect(() => {
        const text = deferredQuery.trim();
        if (!open || text.length < 2) return;
        let cancelled = false;
        const timer = setTimeout(() => {
            searchProductDocs(text)
                .then((found) => {
                    if (!cancelled) setRemoteProducts({ query: text, docs: found });
                })
                .catch((err) => console.warn("Search: product lookup failed:", err));
        }, 300);
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [deferredQuery, open]);
    const searchDocs = useMemo(() => {
        if (!remoteProducts.docs.length) return docs;
        const known = new Set(docs.map((d) => d.id));
        return [...docs, ...remoteProducts.docs.filter((d) => !known.has(d.id))];
    }, [docs, remoteProducts]);

    const allHits = useMemo(() => (hasQuery ? search(searchDocs, deferredQuery) : []), [searchDocs, deferredQuery, hasQuery]);

    const counts = useMemo(() => {
        const byKind = new Map<SearchKind, number>();
        allHits.forEach((h) => byKind.set(h.kind, (byKind.get(h.kind) ?? 0) + 1));
        return byKind;
    }, [allHits]);

    const { top, groups } = useMemo(() => {
        if (filter !== "all") {
            return { top: null, groups: [{ kind: filter, hits: allHits.filter((h) => h.kind === filter).slice(0, 50) }] };
        }
        const best = allHits[0] ?? null;
        return { top: best, groups: groupHits(best ? allHits.slice(1) : allHits, 4) };
    }, [allHits, filter]);

    // Keyboard order matches what's on screen: top result, then each group.
    const options: RecentItem[] = hasQuery ? [...(top ? [top] : []), ...groups.flatMap((g) => g.hits)] : recent;

    useEffect(() => setActive(0), [deferredQuery, filter]);

    useEffect(() => {
        document.getElementById(`global-search-option-${active}`)?.scrollIntoView({ block: "nearest" });
    }, [active]);

    const go = (item: RecentItem) => {
        setRecent(rememberSearch(item));
        closeGlobalSearch();
        navigate(item.href);
    };

    const searchMarketplace = () => {
        const term = queryText.trim();
        closeGlobalSearch();
        navigate(term ? `/marketplace/search?q=${encodeURIComponent(term)}` : "/marketplace");
    };

    const onInputKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((i) => Math.min(i + 1, Math.max(options.length - 1, 0)));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((i) => Math.max(i - 1, 0));
        } else if (e.key === "Enter") {
            e.preventDefault();
            const chosen = options[active];
            if (chosen) go(chosen);
            else if (hasQuery) searchMarketplace();
        }
    };

    const removeRecent = (item: RecentItem) => {
        const next = recent.filter((r) => !(r.id === item.id && r.kind === item.kind));
        writeRecentSearches(next);
        setRecent(next);
    };

    const rowProps = (item: RecentItem, index: number) => ({
        item,
        words,
        index,
        active: index === active,
        onOpen: () => go(item),
        onHover: () => setActive(index),
    });

    let offset = top ? 1 : 0;

    return (
        <Dialog open={open} onOpenChange={(next) => (next ? openGlobalSearch(queryText) : closeGlobalSearch())}>
            <DialogContent
                showCloseButton={false}
                className="top-0 left-0 flex h-[100dvh] max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 p-0 sm:top-[8vh] sm:left-1/2 sm:h-auto sm:max-h-[min(640px,84vh)] sm:max-w-2xl sm:-translate-x-1/2 sm:rounded-2xl sm:border"
            >
                <DialogTitle className="sr-only">Search EazyBuka</DialogTitle>
                <DialogDescription className="sr-only">
                    Search products, stores, events, courses, consultations and pages.
                </DialogDescription>

                {/* Search box */}
                <div className="flex shrink-0 items-center gap-2 border-b border-gray-100 px-3 py-2.5 sm:px-4">
                    <Search className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
                    <input
                        autoFocus
                        type="search"
                        value={queryText}
                        onChange={(e) => setQueryText(e.target.value)}
                        onKeyDown={onInputKeyDown}
                        placeholder="What do you want to find?"
                        aria-label="Search EazyBuka"
                        role="combobox"
                        aria-expanded={options.length > 0}
                        aria-controls="global-search-results"
                        aria-activedescendant={options.length ? `global-search-option-${active}` : undefined}
                        className="min-w-0 flex-1 bg-transparent py-1.5 text-base text-gray-900 placeholder:text-gray-400 focus:outline-none [&::-webkit-search-cancel-button]:hidden"
                    />
                    {loading && hasQuery && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gray-400" aria-label="Loading results" />}
                    {queryText && (
                        <button
                            type="button"
                            onClick={() => setQueryText("")}
                            className="rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 cursor-pointer"
                            aria-label="Clear search"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={closeGlobalSearch}
                        className="shrink-0 rounded-lg px-2 py-1 text-sm font-medium text-gray-600 hover:bg-gray-100 cursor-pointer sm:text-xs sm:ring-1 sm:ring-gray-200"
                    >
                        <span className="sm:hidden">Cancel</span>
                        <span className="hidden sm:inline">Esc</span>
                    </button>
                </div>

                {/* Filter chips, only for kinds that have results */}
                {hasQuery && allHits.length > 0 && (
                    <div className="flex shrink-0 gap-2 overflow-x-auto border-b border-gray-100 px-3 py-2.5 [scrollbar-width:none] sm:px-4 [&::-webkit-scrollbar]:hidden">
                        {FILTERS.filter((f) => f === "all" || (counts.get(f) ?? 0) > 0).map((f) => (
                            <button
                                key={f}
                                type="button"
                                onClick={() => setFilter(f)}
                                aria-pressed={filter === f}
                                className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                                    filter === f ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                                }`}
                            >
                                {f === "all" ? "All" : KIND_META[f].plural}
                                {f !== "all" && <span className="ml-1 opacity-60">{counts.get(f)}</span>}
                            </button>
                        ))}
                    </div>
                )}

                <div id="global-search-results" className="flex-1 overflow-y-auto overscroll-contain px-2 py-3 sm:px-3">
                    {!hasQuery ? (
                        <div className="space-y-6">
                            {recent.length > 0 && (
                                <section>
                                    <div className="mb-1 flex items-center justify-between px-2">
                                        <h3 className="text-sm font-bold text-gray-900">Recent searches</h3>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                writeRecentSearches([]);
                                                setRecent([]);
                                            }}
                                            className="text-xs font-medium text-gray-500 hover:text-gray-900 cursor-pointer"
                                        >
                                            Clear
                                        </button>
                                    </div>
                                    <ul role="listbox" aria-label="Recent searches">
                                        {recent.map((item, i) => (
                                            <ResultRow
                                                key={`${item.kind}-${item.id}`}
                                                {...rowProps(item, i)}
                                                trailing={
                                                    <button
                                                        type="button"
                                                        onClick={() => removeRecent(item)}
                                                        className="rounded-full p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700 sm:opacity-0 sm:group-hover:opacity-100 cursor-pointer"
                                                        aria-label={`Remove ${item.title} from recent searches`}
                                                    >
                                                        <X className="h-4 w-4" />
                                                    </button>
                                                }
                                            />
                                        ))}
                                    </ul>
                                </section>
                            )}

                            <section className="px-2">
                                <h3 className="mb-3 text-sm font-bold text-gray-900">Browse all</h3>
                                <div className="grid grid-cols-2 gap-3">
                                    {BROWSE.map((b) => (
                                        <button
                                            key={b.title}
                                            type="button"
                                            onClick={() => {
                                                closeGlobalSearch();
                                                navigate(b.href);
                                            }}
                                            className={`relative h-20 overflow-hidden rounded-xl bg-gradient-to-br ${b.tone} p-3 text-left transition hover:brightness-105 cursor-pointer sm:h-24`}
                                        >
                                            <span className="text-sm font-bold text-gray-950 sm:text-base">{b.title}</span>
                                            <b.icon className="absolute -right-2 -bottom-2 h-12 w-12 rotate-[20deg] text-white/80 sm:h-14 sm:w-14" aria-hidden />
                                        </button>
                                    ))}
                                </div>
                            </section>

                            <p className="hidden px-2 text-xs text-gray-400 sm:block">
                                Tip: press <kbd className="rounded border border-gray-200 px-1 font-sans">Ctrl K</kbd> or{" "}
                                <kbd className="rounded border border-gray-200 px-1 font-sans">/</kbd> anywhere to search.
                            </p>
                        </div>
                    ) : allHits.length === 0 ? (
                        loading ? (
                            <div className="flex items-center justify-center gap-2 py-16 text-sm text-gray-500">
                                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                                Searching everything…
                            </div>
                        ) : (
                            <div className="px-4 py-14 text-center">
                                <p className="font-semibold text-gray-900">No results for “{deferredQuery.trim()}”</p>
                                <p className="mt-1 text-sm text-gray-500">Check the spelling, or try fewer or different words.</p>
                                <button
                                    type="button"
                                    onClick={searchMarketplace}
                                    className="mt-5 inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-4 py-2 text-sm font-semibold text-white hover:bg-gray-800 cursor-pointer"
                                >
                                    Search the marketplace instead
                                    <ArrowRight className="h-4 w-4" aria-hidden />
                                </button>
                            </div>
                        )
                    ) : (
                        <div className="space-y-5">
                            {top && (
                                <section>
                                    <h3 className="mb-2 px-2 text-sm font-bold text-gray-900">Top result</h3>
                                    <ul role="listbox" aria-label="Top result">
                                        <TopResult hit={top} {...rowProps(top, 0)} />
                                    </ul>
                                </section>
                            )}

                            {groups.map((group) => {
                                const start = offset;
                                offset += group.hits.length;
                                const shown = group.hits.length + (top?.kind === group.kind ? 1 : 0);
                                return (
                                    <section key={group.kind}>
                                        {filter === "all" && (
                                            <div className="mb-1 flex items-center justify-between px-2">
                                                <h3 className="text-sm font-bold text-gray-900">{KIND_META[group.kind].plural}</h3>
                                                {(counts.get(group.kind) ?? 0) > shown && (
                                                    <button
                                                        type="button"
                                                        onClick={() => setFilter(group.kind)}
                                                        className="text-xs font-semibold text-gray-500 hover:text-gray-900 cursor-pointer"
                                                    >
                                                        See all
                                                    </button>
                                                )}
                                            </div>
                                        )}
                                        <ul role="listbox" aria-label={KIND_META[group.kind].plural}>
                                            {group.hits.map((hit, i) => (
                                                <ResultRow key={`${hit.kind}-${hit.id}`} {...rowProps(hit, start + i)} />
                                            ))}
                                        </ul>
                                    </section>
                                );
                            })}

                            {filter === "all" && (
                                <button
                                    type="button"
                                    onClick={searchMarketplace}
                                    className="flex w-full items-center gap-3 rounded-xl px-2 py-2.5 text-left text-sm text-gray-700 hover:bg-gray-50 cursor-pointer"
                                >
                                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gray-100">
                                        <Search className="h-5 w-5 text-gray-500" aria-hidden />
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                        Search the marketplace for “<span className="font-semibold">{deferredQuery.trim()}</span>”
                                    </span>
                                    <ArrowRight className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
                                </button>
                            )}
                        </div>
                    )}
                </div>

                <div className="hidden shrink-0 items-center gap-4 border-t border-gray-100 px-4 py-2 text-[11px] text-gray-400 sm:flex">
                    <span>↑↓ to move</span>
                    <span>↵ to open</span>
                    <span>esc to close</span>
                </div>
            </DialogContent>
        </Dialog>
    );
}

/** Wide search field for the header on tablets and up. */
export function SearchBar() {
    return (
        <button
            type="button"
            onClick={() => openGlobalSearch()}
            className="mx-3 hidden h-10 max-w-md flex-1 items-center gap-2 rounded-full bg-gray-100 px-4 text-sm text-gray-500 transition-colors hover:bg-gray-200/70 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 md:flex"
            aria-label="Search EazyBuka"
        >
            <Search className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-left">Search products, events, courses…</span>
            <kbd className="hidden shrink-0 rounded-md border border-gray-200 bg-white px-1.5 py-0.5 font-sans text-[10px] font-semibold text-gray-500 lg:inline">
                Ctrl K
            </kbd>
        </button>
    );
}

/** Search icon for the header on phones. */
export function SearchIconButton({ className }: { className: string }) {
    return (
        <button type="button" onClick={() => openGlobalSearch()} className={`${className} md:hidden`} aria-label="Search EazyBuka" title="Search">
            <Search className="h-[18px] w-[18px]" />
        </button>
    );
}
