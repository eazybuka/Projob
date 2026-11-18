import { useEffect, useState } from "react"
import { useNetworkStatus } from "@/hooks/use-network-status"
import { Wifi, WifiOff, RefreshCw } from "lucide-react"

/**
 * World-Class Uber/Bolt style Network Status Floating Pill for EazyBuka Provider
 * Displays seamless offline warnings with live reconnect testing,
 * and a celebratory "Back Online" indicator that dismisses automatically.
 */
export function NetworkStatusBar() {
    const { isOnline, isChecking, checkConnection } = useNetworkStatus()
    const [showReconnected, setShowReconnected] = useState(false)
    const [previouslyOffline, setPreviouslyOffline] = useState(false)

    useEffect(() => {
        if (!isOnline) {
            setPreviouslyOffline(true)
            setShowReconnected(false)
        } else if (previouslyOffline) {
            // We just transitioned back online
            setShowReconnected(true)
            const timer = setTimeout(() => {
                setShowReconnected(false)
                setPreviouslyOffline(false)
            }, 3600)
            return () => clearTimeout(timer)
        }
    }, [isOnline, previouslyOffline])

    // If completely online and not in the "just reconnected" transition window, render nothing
    if (isOnline && !showReconnected) {
        return null
    }

    return (
        <div
            role="status"
            aria-live="polite"
            className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-[9999] pointer-events-auto transition-all duration-500 animate-in fade-in slide-in-from-bottom-4 px-3 sm:px-0 max-w-[94vw] sm:max-w-md w-full"
        >
            {!isOnline ? (
                // OFFLINE STATE
                <div className="relative overflow-hidden rounded-2xl bg-slate-900/95 dark:bg-slate-950/95 border border-amber-500/40 shadow-2xl shadow-black/30 backdrop-blur-xl p-3 sm:py-2.5 sm:px-4 text-white flex items-center justify-between gap-3">
                    {/* Ambient subtle warning glow */}
                    <div className="absolute -left-10 -top-10 w-24 h-24 rounded-full bg-rose-500/20 blur-xl pointer-events-none" />

                    <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0 w-8 h-8 rounded-xl bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400">
                            <WifiOff className="w-4 h-4 animate-pulse" />
                            <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-rose-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-rose-500"></span>
                            </span>
                        </div>
                        <div className="truncate">
                            <p className="text-xs sm:text-[13px] font-bold text-white tracking-tight flex items-center gap-1.5">
                                Provider Network Offline
                            </p>
                            <p className="text-[11px] text-slate-300 font-medium truncate">
                                Reconnecting automatically once signal returns
                            </p>
                        </div>
                    </div>

                    <button
                        onClick={() => checkConnection()}
                        disabled={isChecking}
                        className="shrink-0 flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 active:bg-white/25 text-white border border-white/15 text-[11px] font-semibold cursor-pointer transition-colors disabled:opacity-50"
                        title="Check if connection has returned"
                    >
                        <RefreshCw className={`w-3 h-3 ${isChecking ? "animate-spin" : ""}`} />
                        <span>{isChecking ? "Checking..." : "Retry"}</span>
                    </button>
                </div>
            ) : (
                // BACK ONLINE STATE
                <div className="relative overflow-hidden rounded-2xl bg-slate-900/95 dark:bg-slate-950/95 border border-emerald-500/50 shadow-2xl shadow-black/30 backdrop-blur-xl p-3 sm:py-2.5 sm:px-4 text-white flex items-center justify-between gap-3 animate-in fade-in zoom-in-95">
                    {/* Ambient emerald glow */}
                    <div className="absolute -left-10 -top-10 w-24 h-24 rounded-full bg-emerald-500/20 blur-xl pointer-events-none" />

                    <div className="flex items-center gap-3 min-w-0">
                        <div className="relative shrink-0 w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400">
                            <Wifi className="w-4 h-4" />
                            <span className="absolute -top-0.5 -right-0.5 flex h-2 w-2">
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400"></span>
                            </span>
                        </div>
                        <div className="truncate">
                            <p className="text-xs sm:text-[13px] font-bold text-white tracking-tight flex items-center gap-1.5">
                                Back online!
                            </p>
                            <p className="text-[11px] text-emerald-200/90 font-medium truncate">
                                Provider requests & calls live
                            </p>
                        </div>
                    </div>

                    <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 shrink-0">
                        Connected
                    </span>
                </div>
            )}
        </div>
    )
}
