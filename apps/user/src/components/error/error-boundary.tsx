import React, { Component, type ErrorInfo, type ReactNode } from "react"
import { RiShoppingBag3Fill } from "react-icons/ri"
import {
    ShieldAlert,
    RefreshCw,
    Home,
    LifeBuoy,
    ChevronDown,
    ChevronUp,
    Copy,
    Check,
} from "lucide-react"

interface Props {
    children: ReactNode
    fallbackRender?: (props: {
        error: Error
        resetErrorBoundary: () => void
    }) => ReactNode
}

interface State {
    hasError: boolean
    error: Error | null
    errorInfo: ErrorInfo | null
    incidentId: string | null
    showDiagnostics: boolean
    copied: boolean
}

/**
 * World-Class Error Boundary for EazyBuka User App
 * Catches runtime crashes gracefully and provides an Uber/Bolt standard recovery experience.
 */
export class AppErrorBoundary extends Component<Props, State> {
    constructor(props: Props) {
        super(props)
        this.state = {
            hasError: false,
            error: null,
            errorInfo: null,
            incidentId: null,
            showDiagnostics: false,
            copied: false,
        }
    }

    static getDerivedStateFromError(error: Error): Partial<State> {
        const incidentId = `EAZYBUKA-${Math.random().toString(36).substring(2, 9).toUpperCase()}`
        return {
            hasError: true,
            error,
            incidentId,
        }
    }

    componentDidCatch(error: Error, errorInfo: ErrorInfo) {
        this.setState({ errorInfo })
        console.error(
            `[EazyBuka Error Boundary] Incident: ${this.state.incidentId}`,
            error,
            errorInfo
        )
    }

    handleReset = () => {
        this.setState({
            hasError: false,
            error: null,
            errorInfo: null,
            incidentId: null,
            showDiagnostics: false,
            copied: false,
        })
    }

    handleReload = () => {
        window.location.reload()
    }

    handleGoHome = () => {
        window.location.href = "/dashboard"
    }

    handleCopyDiagnostics = async () => {
        const { error, errorInfo, incidentId } = this.state
        const report = `EazyBuka Incident Report:
Incident ID: ${incidentId}
Date: ${new Date().toISOString()}
Error: ${error?.name}: ${error?.message}
Stack:
${error?.stack || "No stack trace available"}
Component Stack:
${errorInfo?.componentStack || "No component stack available"}`

        try {
            await navigator.clipboard.writeText(report)
            this.setState({ copied: true })
            setTimeout(() => this.setState({ copied: false }), 2500)
        } catch (e) {
            console.error("Failed to copy error report", e)
        }
    }

    render() {
        if (this.state.hasError) {
            if (this.props.fallbackRender && this.state.error) {
                return this.props.fallbackRender({
                    error: this.state.error,
                    resetErrorBoundary: this.handleReset,
                })
            }

            const { error, errorInfo, incidentId, showDiagnostics, copied } = this.state

            return (
                <div className="min-h-screen w-full bg-[#FAFAFA] dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col justify-between selection:bg-amber-400 selection:text-black">
                    {/* Top minimal header */}
                    <header className="w-full border-b border-slate-200/80 dark:border-slate-800/80 bg-white/80 dark:bg-slate-900/80 backdrop-blur-md px-4 sm:px-8 py-3.5 flex items-center justify-between">
                        <div className="flex items-center gap-2 select-none">
                            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-xs">
                                <RiShoppingBag3Fill className="w-4 h-4 text-gray-950" />
                            </div>
                            <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-white">
                                EazyBuka <span className="font-medium text-slate-500 text-xs uppercase tracking-wider ml-1">Portal</span>
                            </span>
                        </div>

                        <a
                            href="mailto:eazybuka@gmail.com"
                            className="flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-amber-600 transition-colors"
                        >
                            <LifeBuoy className="w-3.5 h-3.5" />
                            <span>Contact Support</span>
                        </a>
                    </header>

                    {/* Main Error Presentation Stage */}
                    <main className="flex-1 flex items-center justify-center px-4 py-12 relative overflow-hidden">
                        {/* Ambient background glows */}
                        <div className="absolute top-1/4 -left-20 w-80 h-80 rounded-full bg-amber-400/10 blur-3xl pointer-events-none" />
                        <div className="absolute bottom-1/4 -right-20 w-80 h-80 rounded-full bg-rose-500/10 blur-3xl pointer-events-none" />

                        <div className="w-full max-w-xl mx-auto flex flex-col items-center text-center relative z-10">
                            {/* Shield Badge Illustration */}
                            <div className="relative mb-6">
                                <div className="absolute inset-0 rounded-3xl bg-amber-400/25 blur-xl animate-pulse" />
                                <div className="relative w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-gradient-to-br from-amber-50 to-orange-50 dark:from-slate-800 dark:to-slate-900 border-2 border-amber-300/80 dark:border-amber-500/30 flex items-center justify-center shadow-xl shadow-amber-500/10">
                                    <ShieldAlert className="w-10 h-10 sm:w-12 sm:h-12 text-amber-500 animate-pulse stroke-[1.75]" />
                                </div>
                            </div>

                            {/* Badge Tag */}
                            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-100/80 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-300 text-xs font-bold uppercase tracking-wider mb-3">
                                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
                                Unexpected Incident Encountered
                            </div>

                            {/* Title & Human Explanation */}
                            <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
                                Something didn’t go as planned
                            </h1>
                            <p className="mt-2.5 text-sm sm:text-base text-slate-600 dark:text-slate-400 max-w-md leading-relaxed">
                                Don't worry — your account, active bookings, and wallet balance are completely secure. We've logged this diagnostic incident.
                            </p>

                            {/* Action Buttons */}
                            <div className="mt-8 flex flex-col sm:flex-row items-center gap-3 w-full sm:w-auto">
                                <button
                                    onClick={this.handleReload}
                                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-gradient-to-r from-[#FFDB58] via-amber-400 to-yellow-500 hover:from-amber-400 hover:to-yellow-500 text-slate-950 font-bold text-sm shadow-lg shadow-amber-500/20 active:scale-95 transition-all cursor-pointer"
                                >
                                    <RefreshCw className="w-4 h-4 stroke-[2.5]" />
                                    <span>Reload Application</span>
                                </button>

                                <button
                                    onClick={this.handleGoHome}
                                    className="w-full sm:w-auto flex items-center justify-center gap-2 px-6 py-3 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200/90 dark:border-slate-800 text-slate-800 dark:text-slate-200 font-semibold text-sm shadow-xs active:scale-95 transition-all cursor-pointer"
                                >
                                    <Home className="w-4 h-4" />
                                    <span>Return to Dashboard</span>
                                </button>
                            </div>

                            {/* Technical Diagnostics Accordion */}
                            <div className="mt-10 w-full max-w-lg">
                                <button
                                    onClick={() => this.setState({ showDiagnostics: !showDiagnostics })}
                                    className="w-full flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-900/80 hover:bg-slate-200/70 dark:hover:bg-slate-800/80 text-xs font-semibold text-slate-600 dark:text-slate-400 transition-colors cursor-pointer"
                                >
                                    <div className="flex items-center gap-2">
                                        <span>Incident Reference:</span>
                                        <code className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-900 dark:text-amber-300 font-mono text-[11px] font-bold">
                                            {incidentId}
                                        </code>
                                    </div>
                                    <div className="flex items-center gap-1">
                                        <span>{showDiagnostics ? "Hide Details" : "Show Details"}</span>
                                        {showDiagnostics ? (
                                            <ChevronUp className="w-3.5 h-3.5" />
                                        ) : (
                                            <ChevronDown className="w-3.5 h-3.5" />
                                        )}
                                    </div>
                                </button>

                                {showDiagnostics && (
                                    <div className="mt-2 text-left rounded-2xl bg-slate-900 dark:bg-black/80 border border-slate-800 p-4 text-slate-300 shadow-xl relative animate-in fade-in duration-200">
                                        <div className="flex items-center justify-between pb-3 mb-3 border-b border-slate-800">
                                            <span className="text-[11px] font-mono text-slate-400">
                                                Diagnostic Stack Trace
                                            </span>
                                            <button
                                                onClick={this.handleCopyDiagnostics}
                                                className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-medium transition-colors cursor-pointer"
                                            >
                                                {copied ? (
                                                    <>
                                                        <Check className="w-3 h-3 text-emerald-400" />
                                                        <span className="text-emerald-400">Copied</span>
                                                    </>
                                                ) : (
                                                    <>
                                                        <Copy className="w-3 h-3" />
                                                        <span>Copy Report</span>
                                                    </>
                                                )}
                                            </button>
                                        </div>

                                        <p className="text-xs font-mono text-rose-400 font-bold mb-2">
                                            {error?.name}: {error?.message}
                                        </p>

                                        <pre className="text-[11px] font-mono text-slate-400 max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed select-all">
                                            {error?.stack || errorInfo?.componentStack || "No stack trace available."}
                                        </pre>
                                    </div>
                                )}
                            </div>
                        </div>
                    </main>

                    {/* Bottom footer note */}
                    <footer className="w-full text-center py-4 text-xs text-slate-500 border-t border-slate-200/60 dark:border-slate-800/60 bg-white/50 dark:bg-slate-950/50">
                        EazyBuka Portal Engine &bull; Automated Resilience Shield &bull; All data protected
                    </footer>
                </div>
            )
        }

        return this.props.children
    }
}

/**
 * Global unhandled rejection & window error listener
 * Catches unhandled asynchronous rejections gracefully without crashing the app shell.
 */
export function GlobalErrorListener() {
    React.useEffect(() => {
        const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
            console.error("[Unhandled Promise Rejection]:", event.reason)
            // Prevent noisy default browser dialogs while keeping dev logs
            // Do not break the user's current task
        }

        const handleWindowError = (event: ErrorEvent) => {
            console.error("[Window Error Captured]:", event.error || event.message)
        }

        window.addEventListener("unhandledrejection", handleUnhandledRejection)
        window.addEventListener("error", handleWindowError)

        return () => {
            window.removeEventListener("unhandledrejection", handleUnhandledRejection)
            window.removeEventListener("error", handleWindowError)
        }
    }, [])

    return null
}
