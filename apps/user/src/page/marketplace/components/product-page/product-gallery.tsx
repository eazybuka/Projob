import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, X, ZoomIn } from "lucide-react";

interface ProductGalleryProps {
    images: string[];
    title: string;
    /** Jump to this image (an option's photo was picked). */
    focus?: string;
    /** Badges over the top-left corner of the main image. */
    badges?: ReactNode;
    /** A button over the top-right corner (wishlist). */
    corner?: ReactNode;
}

/**
 * Product photos (spec 0009 product page): full-width and swipeable on phones with a "1/6"
 * counter, a large image with thumbnails on wider screens. Tapping opens a full-screen
 * viewer with pinch and double-tap zoom.
 */
export function ProductGallery({ images, title, focus, badges, corner }: ProductGalleryProps) {
    const list = images.length ? images : [""];
    const [index, setIndex] = useState(0);
    const [viewer, setViewer] = useState<number | null>(null);
    const strip = useRef<HTMLDivElement>(null);

    const goTo = useCallback((i: number, smooth = true) => {
        const next = Math.max(0, Math.min(list.length - 1, i));
        setIndex(next);
        const el = strip.current;
        if (el) el.scrollTo({ left: next * el.clientWidth, behavior: smooth ? "smooth" : "auto" });
    }, [list.length]);

    // An option's photo was picked: show it.
    useEffect(() => {
        if (!focus) return;
        const i = list.indexOf(focus);
        if (i >= 0) goTo(i);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focus]);

    const onScroll = () => {
        const el = strip.current;
        if (el && el.clientWidth) setIndex(Math.round(el.scrollLeft / el.clientWidth));
    };

    return (
        <div className="space-y-3">
            <div className="relative -mx-3 sm:mx-0 sm:rounded-3xl bg-slate-50 sm:border border-slate-200/90 overflow-hidden">
                <div
                    ref={strip}
                    onScroll={onScroll}
                    className="flex overflow-x-auto snap-x snap-mandatory scrollbar-none aspect-square sm:aspect-square"
                    aria-roledescription="carousel"
                    aria-label={`${title} photos`}
                >
                    {list.map((src, i) => (
                        <button
                            key={`${src}-${i}`}
                            type="button"
                            onClick={() => src && setViewer(i)}
                            className="relative w-full h-full shrink-0 snap-center cursor-zoom-in"
                            aria-label={`Photo ${i + 1} of ${list.length}, open full screen`}
                        >
                            {src ? (
                                <img src={src} alt={i === 0 ? title : `${title}, photo ${i + 1}`} className="w-full h-full object-cover" loading={i === 0 ? "eager" : "lazy"} />
                            ) : (
                                <span className="w-full h-full block bg-slate-100" />
                            )}
                        </button>
                    ))}
                </div>

                {badges && <div className="absolute top-3 left-3 flex flex-col gap-1 items-start pointer-events-none">{badges}</div>}
                {corner && <div className="absolute top-3 right-3">{corner}</div>}
                {list.length > 1 && (
                    <span className="absolute bottom-3 right-3 px-2.5 py-1 rounded-full bg-gray-950/70 text-white text-[11px] font-bold tabular-nums pointer-events-none">
                        {index + 1}/{list.length}
                    </span>
                )}
                {list.length > 1 && (
                    <>
                        <button
                            type="button"
                            onClick={() => goTo(index - 1)}
                            disabled={index === 0}
                            aria-label="Previous photo"
                            className="hidden sm:flex absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 shadow items-center justify-center disabled:opacity-0 cursor-pointer"
                        >
                            <ChevronLeft className="w-5 h-5" />
                        </button>
                        <button
                            type="button"
                            onClick={() => goTo(index + 1)}
                            disabled={index === list.length - 1}
                            aria-label="Next photo"
                            className="hidden sm:flex absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-white/90 shadow items-center justify-center disabled:opacity-0 cursor-pointer"
                        >
                            <ChevronRight className="w-5 h-5" />
                        </button>
                    </>
                )}
                <span className="hidden sm:flex absolute bottom-3 left-3 items-center gap-1 px-2 py-1 rounded-full bg-white/90 text-[10px] font-bold text-gray-700 pointer-events-none">
                    <ZoomIn className="w-3 h-3" /> Click to zoom
                </span>
            </div>

            {/* Thumbnails on wider screens; phones swipe. */}
            {list.length > 1 && (
                <div className="hidden sm:flex items-center gap-2.5 overflow-x-auto pb-1 scrollbar-none">
                    {list.map((src, i) => (
                        <button
                            key={`${src}-thumb-${i}`}
                            type="button"
                            onClick={() => goTo(i)}
                            aria-label={`Show photo ${i + 1}`}
                            aria-current={i === index}
                            className={`w-16 h-16 rounded-xl overflow-hidden border-2 shrink-0 cursor-pointer ${
                                i === index ? "border-amber-400 ring-2 ring-amber-400/30" : "border-slate-200 opacity-70 hover:opacity-100"
                            }`}
                        >
                            <img src={src} alt="" className="w-full h-full object-cover" loading="lazy" />
                        </button>
                    ))}
                </div>
            )}

            {viewer !== null && <PhotoViewer images={list} start={viewer} title={title} onClose={() => setViewer(null)} />}
        </div>
    );
}

/** Full-screen photos: swipe between them, pinch or double-tap to zoom, Escape or × to close. */
function PhotoViewer({ images, start, title, onClose }: { images: string[]; start: number; title: string; onClose: () => void }) {
    const [i, setI] = useState(start);
    const [scale, setScale] = useState(1);
    const [offset, setOffset] = useState({ x: 0, y: 0 });
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const pinch = useRef<{ dist: number; scale: number } | null>(null);
    const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
    const swipe = useRef<number | null>(null);
    const lastTap = useRef(0);

    const reset = () => {
        setScale(1);
        setOffset({ x: 0, y: 0 });
    };
    const show = useCallback((n: number) => {
        setI((n + images.length) % images.length);
        reset();
    }, [images.length]);

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
            if (e.key === "ArrowRight") show(i + 1);
            if (e.key === "ArrowLeft") show(i - 1);
        };
        document.addEventListener("keydown", onKey);
        const overflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = overflow;
        };
    }, [i, onClose, show]);

    const distance = () => {
        const [a, b] = [...pointers.current.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const onPointerDown = (e: React.PointerEvent) => {
        (e.target as Element).setPointerCapture?.(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) {
            pinch.current = { dist: distance(), scale };
            drag.current = null;
            swipe.current = null;
        } else if (pointers.current.size === 1) {
            const now = Date.now();
            if (now - lastTap.current < 300) {
                // Double tap: zoom in, or back out.
                if (scale > 1) reset();
                else setScale(2.5);
                lastTap.current = 0;
                return;
            }
            lastTap.current = now;
            if (scale > 1) drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
            else swipe.current = e.clientX;
        }
    };
    const onPointerMove = (e: React.PointerEvent) => {
        if (!pointers.current.has(e.pointerId)) return;
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pinch.current && pointers.current.size === 2) {
            setScale(Math.min(4, Math.max(1, pinch.current.scale * (distance() / pinch.current.dist))));
        } else if (drag.current) {
            setOffset({ x: drag.current.ox + e.clientX - drag.current.x, y: drag.current.oy + e.clientY - drag.current.y });
        }
    };
    const onPointerUp = (e: React.PointerEvent) => {
        pointers.current.delete(e.pointerId);
        if (pointers.current.size < 2) pinch.current = null;
        if (swipe.current !== null && pointers.current.size === 0) {
            const dx = e.clientX - swipe.current;
            if (Math.abs(dx) > 50) show(dx < 0 ? i + 1 : i - 1);
            swipe.current = null;
        }
        if (pointers.current.size === 0) {
            drag.current = null;
            if (scale <= 1.02) reset();
        }
    };

    return (
        <div className="fixed inset-0 z-50 bg-black/95 flex flex-col" role="dialog" aria-modal="true" aria-label={`${title} photos`}>
            <div className="flex items-center justify-between px-4 py-3 text-white">
                <span className="text-xs font-bold tabular-nums">{i + 1}/{images.length}</span>
                <button type="button" onClick={onClose} aria-label="Close" className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center cursor-pointer">
                    <X className="w-5 h-5" />
                </button>
            </div>
            <div
                className="flex-1 overflow-hidden flex items-center justify-center select-none"
                style={{ touchAction: "none" }}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                onWheel={(e) => setScale((s) => Math.min(4, Math.max(1, s - e.deltaY / 500)))}
            >
                <img
                    src={images[i]}
                    alt={`${title}, photo ${i + 1}`}
                    draggable={false}
                    className="max-w-full max-h-full object-contain transition-transform duration-75"
                    style={{ transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})` }}
                />
            </div>
            {images.length > 1 && (
                <div className="hidden sm:flex justify-center gap-3 pb-6">
                    <button type="button" onClick={() => show(i - 1)} aria-label="Previous photo" className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center cursor-pointer">
                        <ChevronLeft className="w-5 h-5" />
                    </button>
                    <button type="button" onClick={() => show(i + 1)} aria-label="Next photo" className="w-10 h-10 rounded-full bg-white/10 text-white flex items-center justify-center cursor-pointer">
                        <ChevronRight className="w-5 h-5" />
                    </button>
                </div>
            )}
        </div>
    );
}
