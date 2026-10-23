import { useTheme } from "next-themes"
import { Toaster as Sonner, toast as sonnerToast, type ToasterProps } from "sonner"
import { RiShoppingBag3Fill } from "react-icons/ri"
import { Check, AlertTriangle, AlertCircle, Info, Loader2 } from "lucide-react"

/**
 * Branded EazyBuka Provider Toast Icon
 * Combines the signature EazyBuka golden emblem with a contextual status badge.
 * Self-contained without external margins so the toaster layout controls spacing cleanly.
 */
export const EazyBukaToastIcon = ({
    type = "info",
}: {
    type?: "success" | "error" | "warning" | "info" | "loading" | "default"
}) => {
    const badgeConfig = {
        success: {
            bg: "bg-emerald-500",
            icon: <Check className="w-2.5 h-2.5 text-white stroke-[3]" />,
        },
        error: {
            bg: "bg-rose-500",
            icon: <AlertCircle className="w-2.5 h-2.5 text-white stroke-[3]" />,
        },
        warning: {
            bg: "bg-amber-500",
            icon: <AlertTriangle className="w-2.5 h-2.5 text-white stroke-[3]" />,
        },
        info: {
            bg: "bg-blue-600",
            icon: <Info className="w-2.5 h-2.5 text-white stroke-[3]" />,
        },
        loading: {
            bg: "bg-amber-600",
            icon: <Loader2 className="w-2.5 h-2.5 text-white animate-spin stroke-[3]" />,
        },
        default: {
            bg: "bg-amber-500",
            icon: <RiShoppingBag3Fill className="w-2.5 h-2.5 text-gray-950" />,
        },
    }

    const currentBadge = badgeConfig[type] || badgeConfig.default

    return (
        <div className="relative flex items-center justify-center shrink-0 w-8 h-8 select-none">
            {/* Ambient aura */}
            <div className="absolute inset-0 rounded-xl bg-amber-400/20 blur-xs pointer-events-none" />

            {/* EazyBuka Golden Icon Badge */}
            <div className="relative w-8 h-8 rounded-xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-xs border border-amber-200/60 shrink-0">
                <RiShoppingBag3Fill className="w-4 h-4 text-gray-950" />
            </div>

            {/* Status Indicator Badge */}
            <div
                className={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full ${currentBadge.bg} flex items-center justify-center shadow-xs border-2 border-white dark:border-slate-900 transition-transform duration-200 scale-100 z-10`}
            >
                {currentBadge.icon}
            </div>
        </div>
    )
}

/**
 * World-Class Redesigned Toaster for EazyBuka Provider
 * Styled with generous breathing room, glassmorphism, brand geometry, high legibility, and integrated branding.
 */
const Toaster = ({ ...props }: ToasterProps) => {
    const { theme = "system" } = useTheme()

    return (
        <Sonner
            theme={theme as ToasterProps["theme"]}
            className="toaster group font-sans"
            position="top-right"
            expand={false}
            closeButton
            richColors={false}
            duration={4200}
            style={
                {
                    "--toast-icon-margin-start": "0px",
                    "--toast-icon-margin-end": "14px",
                    "--normal-bg": "var(--popover)",
                    "--normal-text": "var(--popover-foreground)",
                    "--normal-border": "var(--border)",
                } as React.CSSProperties
            }
            icons={{
                success: <EazyBukaToastIcon type="success" />,
                error: <EazyBukaToastIcon type="error" />,
                warning: <EazyBukaToastIcon type="warning" />,
                info: <EazyBukaToastIcon type="info" />,
                loading: <EazyBukaToastIcon type="loading" />,
            }}
            toastOptions={{
                classNames: {
                    toast:
                        "group toast relative overflow-hidden !rounded-2xl !p-4 !px-4.5 !py-3.5 !border !border-slate-200/90 dark:!border-slate-800/80 !bg-white/95 dark:!bg-slate-900/95 !backdrop-blur-xl !shadow-xl !shadow-slate-900/10 dark:!shadow-black/40 flex items-center !gap-3.5 transition-all duration-300",
                    icon: "!w-8 !h-8 !min-w-[32px] !max-w-[32px] !mr-3.5 !flex !items-center !justify-center !self-start sm:!self-center shrink-0",
                    content: "!flex !flex-col !gap-1 !min-w-0 !flex-1 !overflow-hidden",
                    title: "!text-[13px] !font-bold !text-slate-900 dark:!text-slate-100 !leading-snug tracking-tight",
                    description:
                        "!text-xs !font-medium !text-slate-600 dark:!text-slate-400 !leading-relaxed mt-0.5",
                    actionButton:
                        "!bg-amber-400 hover:!bg-amber-500 !text-slate-950 !font-bold !text-xs !px-3 !py-1.5 !rounded-xl !shadow-xs !transition-colors cursor-pointer shrink-0 ml-auto",
                    cancelButton:
                        "!bg-slate-100 hover:!bg-slate-200 dark:!bg-slate-800 !text-slate-700 dark:!text-slate-300 !font-semibold !text-xs !px-3 !py-1.5 !rounded-xl !transition-colors cursor-pointer shrink-0",
                    closeButton:
                        "!bg-slate-100/80 hover:!bg-slate-200 dark:!bg-slate-800/80 dark:hover:!bg-slate-700 !text-slate-500 hover:!text-slate-800 dark:hover:!text-slate-200 !border-0 !rounded-full !w-5 !h-5 !transition-all !cursor-pointer",
                    success:
                        "!border-emerald-200/70 dark:!border-emerald-900/40 bg-gradient-to-r from-emerald-500/5 to-transparent",
                    error:
                        "!border-rose-200/70 dark:!border-rose-900/40 bg-gradient-to-r from-rose-500/5 to-transparent",
                    warning:
                        "!border-amber-200/70 dark:!border-amber-900/40 bg-gradient-to-r from-amber-500/5 to-transparent",
                    info:
                        "!border-blue-200/70 dark:!border-blue-900/40 bg-gradient-to-r from-blue-500/5 to-transparent",
                },
            }}
            {...props}
        />
    )
}

/**
 * Brand-Rich Custom Toast Notification Helper for Provider
 */
export const notify = {
    success: (title: string, description?: string, options?: any) =>
        sonnerToast.success(title, { description, ...options }),
    error: (title: string, description?: string, options?: any) =>
        sonnerToast.error(title, { description, ...options }),
    warning: (title: string, description?: string, options?: any) =>
        sonnerToast.warning(title, { description, ...options }),
    info: (title: string, description?: string, options?: any) =>
        sonnerToast.info(title, { description, ...options }),
    loading: (title: string, description?: string, options?: any) =>
        sonnerToast.loading(title, { description, ...options }),
    dismiss: (toastId?: string | number) => sonnerToast.dismiss(toastId),
    promise: sonnerToast.promise,
    custom: sonnerToast.custom,
}

export { Toaster, sonnerToast as toast }
