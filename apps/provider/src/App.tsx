import { BrowserRouter as Router, Outlet, Route, Routes, useNavigate, Navigate, useParams } from "react-router-dom";
import { lazyPage } from "@/lib/lazy-page";
import {
    Bell,
    ShieldCheck,
    ShieldAlert,
    LogOut,
    Settings as SettingsIcon,
    BriefcaseBusiness,
    MessageSquare,
    Eye,
    EyeOff,
    LifeBuoy,
    FileText,
} from "lucide-react";

// The help and legal pages live in the customer app.
const USER_APP_URL = (import.meta.env.VITE_USER_APP_URL || "https://projob-user.vercel.app").replace(/\/+$/, "");
import { useBalanceVisibility } from "@/hooks/use-balance-visibility";
import './App.css'
import { Toaster, toast } from "@/components/ui/sonner.tsx";
import { NetworkStatusBar } from "@/components/network/network-status-bar.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader.tsx";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar.tsx";
import { AppSidebar } from "@/components/ui/app-sidebar.tsx";
import { Suspense, useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import { syncProviderLocation } from "@/lib/location-sync.ts";
import {
    RiMenuLine,
    RiCloseLine,
    RiShoppingBag3Fill
} from "react-icons/ri";
import { FaWallet } from "react-icons/fa";
import { Button } from "@/components/ui/button.tsx";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
    DropdownMenuLabel,

} from "@/components/ui/dropdown-menu.tsx";
import { EventCreationProvider } from "@/context/event-creation-context.tsx";
import {useAuth} from "@/context/auth-context.tsx";
import ProtectedRoute from "@/components/protected-route.tsx";
import PublicRoute from "@/components/public-route.tsx";
import FeatureRoute from "@/components/feature-route.tsx";
import { SERVICES_ENABLED } from "@/lib/features";
import {requestNotificationPermission , listenToForegroundMessages} from "@/services/fcmServices.ts";
import { useProviderBadges } from "@/hooks/use-provider-badges.tsx";
import { NotificationDrawer } from "@/components/notifications/notification-drawer.tsx";
import { CallProvider } from "@/context/call-context.tsx";
import { useInstallPrompt } from "@/hooks/use-install-prompt";
import { usePwaUpdate } from "@/hooks/use-pwa-update";
import { useNotificationPermission } from "@/hooks/use-notification-permission";
import { useForegroundNotifications } from "@/hooks/use-foreground-notifications";
import { InstallPromptSheet } from "@/components/pwa/install-prompt-sheet";
import { UpdatePrompt } from "@/components/pwa/update-prompt";
import { NotificationPermissionCard } from "@/components/pwa/notification-permission-card";
import { NotificationToast } from "@/components/pwa/notification-toast";
import { PendingCallablesIndicator } from "@/components/pwa/pending-callables-indicator";
import { useUserProfile } from "@/hooks/use-user-profile";
import { useRouteTitle } from "@/hooks/use-route-title";

// Pages load when they're first opened (PERF-02): the first visit downloaded every page.
const SignUpPage = lazyPage(() => import("@/pages/auth/sign-up.tsx"));
const ForgotPasswordPage = lazyPage(() => import("@/pages/auth/forgot-password.tsx"));
const ProviderNotFoundPage = lazyPage(() => import("@/pages/not-found/not-found.tsx"));
const HomePage = lazyPage(() => import("@/pages/dashboard/home.tsx"));
const VerifyPage = lazyPage(() => import("@/pages/dashboard/verify.tsx"));
const ServiceProviderPage = lazyPage(() => import("@/pages/service-provider/service-provider.tsx"));
const SelectServices = lazyPage(() => import("@/pages/service-provider/select-services.tsx"));
const UploadWorkProof = lazyPage(() => import("@/pages/service-provider/upload-work-proof.tsx"));
const FieldExpertPage = lazyPage(() => import("@/pages/field-expert/field-expert.tsx"));
const SelectExpertise = lazyPage(() => import("@/pages/field-expert/select-expertise.tsx"));
const AddDetailsPage = lazyPage(() => import("@/pages/field-expert/add-details.tsx"));
const UploadCoursePage = lazyPage(() => import("@/pages/field-expert/upload-course.tsx"));
const EventPage = lazyPage(() => import("@/pages/events/event.tsx"));
const AddEvent = lazyPage(() => import("@/pages/events/add-event.tsx"));
const AddEventPage2 = lazyPage(() => import("@/pages/events/add-event2.tsx"));
const AddEventPage3 = lazyPage(() => import("@/pages/events/add-event3.tsx"));
const EventDetails = lazyPage(() => import("@/pages/events/event-details.tsx"));
const CheckInGuest = lazyPage(() => import("@/pages/events/check-in-guest.tsx"));
const CourseDetailsPage = lazyPage(() => import("@/pages/field-expert/course-details.tsx"));
const ConsultationDetails = lazyPage(() => import("@/pages/bookings/consultation-details.tsx"));
const BookingsPage = lazyPage(() => import("@/pages/bookings/bookings.tsx"));
const BookingDetailsPage = lazyPage(() => import("@/pages/bookings/booking-details.tsx"));
const CourseDetails = lazyPage(() => import("@/pages/bookings/course-details.tsx"));
const GradeCandidatePage = lazyPage(() => import("@/pages/bookings/grade-candidate.tsx"));
const MessageClientPage = lazyPage(() => import("@/pages/bookings/message-client.tsx"));
const ConsultationCallPage = lazyPage(() => import("@/pages/bookings/consultation-call.tsx"));
const AllConsultationsPage = lazyPage(() => import("@/pages/field-expert/consultations.tsx"));
const MessagesInboxPage = lazyPage(() => import("@/pages/messages/inbox.tsx"));
const NotificationsPage = lazyPage(() => import("@/pages/notifications/notifications.tsx"));
const ServicesCourse = lazyPage(() => import("@/pages/field-expert/services-course.tsx"));
const CreateConsultation = lazyPage(() => import("@/pages/field-expert/create-consultation.tsx"));
const WalletPage = lazyPage(() => import("@/pages/wallet/wallet.tsx"));
const WithdrawFundsPage = lazyPage(() => import("@/pages/wallet/withdraw-funds.tsx"));
const TopUpPage = lazyPage(() => import("@/pages/wallet/top-up.tsx"));
const PaymentCallback = lazyPage(() => import("@/pages/payment/payment-callback.tsx"));
const SettingsPage = lazyPage(() => import("@/pages/settings/setings.tsx"));
const ProviderProductsPage = lazyPage(() => import("@/pages/marketplace/products.tsx"));
const ProviderEditProductPage = lazyPage(() => import("@/pages/marketplace/edit-product.tsx"));
const ProviderOrdersPage = lazyPage(() => import("@/pages/marketplace/orders.tsx"));
const ProviderShippingPage = lazyPage(() => import("@/pages/marketplace/shipping.tsx"));
const ProviderPromotersPage = lazyPage(() => import("@/pages/marketplace/promoters.tsx"));
const ProviderFlashSalesPage = lazyPage(() => import("@/pages/marketplace/flash-sales.tsx"));
const SignInPage = lazyPage(() => import("@/pages/auth/sign-in.tsx").then((m) => ({ default: m.SignInPage })));

function DashboardHeader() {
    const { user, signOut } = useAuth();
    const { messagesCount, notificationsCount } = useProviderBadges();
    const navigate = useNavigate();

    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const { displayName, photo: avatarSrc } = useUserProfile("Partner");
    const { hidden: balanceHidden, toggle: toggleBalance } = useBalanceVisibility();
    const [isVerified, setIsVerified] = useState<boolean>(false);

    useEffect(() => {
        if (!user?.uid) return;

        // Request notification permission and get FCM token
        requestNotificationPermission(user.uid);
        listenToForegroundMessages(navigate);

        // Optimally synchronize live GPS location in background (throttled & distance-filtered)
        syncProviderLocation({ userId: user.uid }).catch(() => {});

        // Live Wallet balance listener
        const unsubWallet = onSnapshot(doc(db, "wallets", user.uid), (snap) => {
            if (snap.exists()) {
                setWalletBalance(Number(snap.data()?.balance) || 0);
            } else {
                setWalletBalance(0);
            }
        });

        // User / Provider profile listener
        const unsubUser = onSnapshot(doc(db, "users", user.uid), (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                // The badge is about identity (KYC). BUG-076: a services-document listener used to
                // overwrite this with service-provider approval, so KYC-approved sellers showed
                // "Pending KYC".
                setIsVerified(data.kycStatus === "approved" || Boolean(data.isVerified || data.verified));
            }
        });


        return () => {
            unsubWallet();
            unsubUser();
        };
    }, [user?.uid]);

    const { open, toggleSidebar, isMobile } = useSidebar();
    const isActuallyOpen = isMobile ? false : open;

    const handleSignOut = async () => {
        try {
            await signOut();
            toast.success("Signed out successfully");
            navigate("/", { replace: true });
        } catch (e: any) {
            console.error("Error signing out:", e);
            toast.error(e?.message || "Failed to sign out. Please try again.");
        }
    };


    return (
        <header className="pt-safe-0 px-safe fixed top-0 right-0 left-0 z-40 w-full border-b border-slate-200/80 bg-white/90 backdrop-blur-md supports-[backdrop-filter]:bg-white/75 shadow-xs transition-all">
            <div className="flex h-14 sm:h-16 items-center justify-between px-2.5 sm:px-4 md:px-6">
                {/* Left side: Hamburger Toggle + Branded Logo */}
                <div className="flex items-center gap-1.5 sm:gap-3">
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={toggleSidebar}
                        className={`
                            h-8 w-8 sm:h-9 sm:w-9 rounded-xl transition-all duration-300 ease-in-out cursor-pointer shrink-0
                            ${isActuallyOpen
                                ? 'hover:bg-red-50 text-red-600'
                                : 'hover:bg-amber-50 text-gray-700 hover:text-amber-700'
                            }
                        `}
                        aria-label={isActuallyOpen ? "Close sidebar" : "Open sidebar"}
                    >
                        <div className="relative w-4.5 h-4.5 sm:w-5 sm:h-5 overflow-hidden">
                            <RiMenuLine
                                className={`
                                    absolute inset-0 w-4.5 h-4.5 sm:w-5 sm:h-5 
                                    transition-all duration-300 ease-in-out
                                    ${isActuallyOpen
                                        ? 'opacity-0 rotate-90 scale-75 translate-x-2'
                                        : 'opacity-100 rotate-0 scale-100 translate-x-0'
                                    }
                                `}
                            />
                            <RiCloseLine
                                className={`
                                    absolute inset-0 w-4.5 h-4.5 sm:w-5 sm:h-5 
                                    transition-all duration-300 ease-in-out
                                    ${isActuallyOpen
                                        ? 'opacity-100 rotate-0 scale-100 translate-x-0'
                                        : 'opacity-0 -rotate-90 scale-75 -translate-x-2'
                                    }
                                `}
                            />
                        </div>
                    </Button>

                    <div
                        onClick={() => navigate("/dashboard")}
                        className="flex items-center gap-2 cursor-pointer group select-none"
                    >
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform duration-200 shrink-0">
                            <RiShoppingBag3Fill className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-950" />
                        </div>
                        <div className="flex items-center gap-1.5 sm:gap-2">
                            {/* Wordmark from 380px: on a 360px phone the header row was 9px too wide and
                                every page scrolled sideways (BUG-052). The logo stays. */}
                            <span className="hidden min-[380px]:inline text-base sm:text-lg font-black tracking-tight text-gray-900 group-hover:text-amber-600 transition-colors">
                                EazyBuka
                            </span>
                            <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100/80 text-amber-900 border border-amber-200">
                                Provider
                            </span>
                        </div>
                    </div>
                </div>

                {/* Right side: Live Wallet Pill, Quick link, Notifications & Partner Profile Dropdown */}
                <div className="flex items-center gap-1.5 sm:gap-3">
                    {/* Live Wallet Pill */}
                    <div className="flex items-center rounded-full bg-amber-50/90 border border-amber-200/90 text-gray-950 text-[11px] sm:text-sm font-semibold shadow-2xs hover:shadow-xs transition-all shrink-0">
                        <button
                            onClick={() => navigate("/wallet")}
                            className="flex items-center gap-1 sm:gap-2 pl-2 sm:pl-3.5 pr-1 py-1 sm:py-1.5 rounded-l-full hover:bg-amber-100 transition-colors cursor-pointer active:scale-[0.98]"
                            title="View wallet & balance"
                        >
                            <span className="hidden xs:inline-block w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                            <FaWallet className="text-amber-600 w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span className="font-bold whitespace-nowrap">
                                {walletBalance === null ? "..." : balanceHidden ? "₦••••" : `₦${walletBalance.toLocaleString("en-NG")}`}
                            </span>
                        </button>
                        <button
                            onClick={toggleBalance}
                            className="flex items-center pl-1 pr-2 sm:pr-3 py-1 sm:py-1.5 rounded-r-full text-amber-700 hover:bg-amber-100 transition-colors cursor-pointer"
                            title={balanceHidden ? "Show balance" : "Hide balance"}
                            aria-label={balanceHidden ? "Show balance" : "Hide balance"}
                            aria-pressed={balanceHidden}
                        >
                            {balanceHidden
                                ? <EyeOff className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                : <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />}
                        </button>
                    </div>

                    {/* Quick navigation link */}
                    <button
                        onClick={() => navigate("/bookings")}
                        className="hidden md:flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-700 hover:text-gray-900 hover:bg-gray-100/80 transition-colors cursor-pointer"
                    >
                        My Bookings
                    </button>

                    {/* Notification Drawer with Bell Trigger */}
                    <NotificationDrawer />

                    {/* Messages Inbox Quick Action with Live Red Dot */}
                    <button
                        onClick={() => navigate("/messages")}
                        className="relative flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-slate-50/90 hover:bg-slate-100 border border-slate-200/90 text-gray-700 transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95 shrink-0"
                        title="Messages"
                        aria-label="Messages"
                    >
                        <MessageSquare className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-700" />
                        {messagesCount > 0 && (
                            <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-[16px] sm:min-w-[18px] h-[16px] sm:h-[18px] px-1 text-[9px] sm:text-[10px] font-black rounded-full text-white bg-red-500 animate-pulse shadow-xs">
                                {messagesCount > 9 ? "9+" : messagesCount}
                            </span>
                        )}
                    </button>

                    {/* Partner Profile Dropdown */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                className="flex items-center gap-1 sm:gap-2 p-0.5 sm:px-2.5 sm:py-1.5 rounded-full hover:bg-gray-100 border border-transparent hover:border-gray-200 transition-all cursor-pointer focus:outline-hidden shrink-0"
                                aria-label="Partner menu"
                            >
                                <div className="relative">
                                    <img
                                        src={avatarSrc}
                                        alt={displayName}
                                        className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover ring-1.5 sm:ring-2 ring-amber-300"
                                    />
                                    <span className="absolute bottom-0 right-0 w-2 h-2 sm:w-2.5 sm:h-2.5 bg-emerald-500 rounded-full border-2 border-white" />
                                </div>
                                <span className="hidden sm:inline text-xs font-bold text-gray-800 max-w-[100px] truncate">
                                    {displayName}
                                </span>
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-64 p-2 shadow-xl border border-slate-200/80 rounded-2xl bg-white animate-in fade-in slide-in-from-top-2 duration-150">
                            <div className="px-3 py-2.5 mb-1.5 bg-gradient-to-r from-amber-50/80 via-yellow-50/60 to-amber-50/40 rounded-xl border border-amber-100">
                                <div className="flex items-center justify-between gap-2">
                                    <p className="font-bold text-sm text-gray-950 truncate">{displayName}</p>
                                    {isVerified ? (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                            <ShieldCheck className="w-3 h-3 text-emerald-600" /> Verified
                                        </span>
                                    ) : (
                                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200">
                                            <ShieldAlert className="w-3 h-3 text-amber-600" /> Pending KYC
                                        </span>
                                    )}
                                </div>
                                <p className="text-xs text-gray-500 truncate mt-0.5">
                                    {user?.email}
                                </p>
                            </div>

                            {SERVICES_ENABLED && (
                                <DropdownMenuItem
                                    onClick={() => navigate("/service-provider")}
                                    className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                                >
                                    <BriefcaseBusiness className="mr-2.5 h-4 w-4 text-blue-600" />
                                    <span>Service Catalog</span>
                                </DropdownMenuItem>
                            )}

                            <DropdownMenuItem
                                onClick={() => navigate("/wallet")}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <FaWallet className="mr-2.5 h-4 w-4 text-emerald-600" />
                                <span>Wallet & Payouts</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                                onClick={() => navigate("/settings")}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <SettingsIcon className="mr-2.5 h-4 w-4 text-gray-600" />
                                <span>Account Settings</span>
                            </DropdownMenuItem>

                            <DropdownMenuSeparator className="my-1.5" />
                            {/* The help and legal pages live in the customer app. */}
                            <DropdownMenuLabel className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Help &amp; legal</DropdownMenuLabel>
                            <DropdownMenuItem
                                onClick={() => window.open(`${USER_APP_URL}/help`, "_blank", "noopener")}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2 text-xs font-medium text-gray-600"
                            >
                                <LifeBuoy className="mr-2.5 h-4 w-4 text-gray-400" />
                                <span>Help Center</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() => window.open(`${USER_APP_URL}/terms`, "_blank", "noopener")}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2 text-xs font-medium text-gray-600"
                            >
                                <FileText className="mr-2.5 h-4 w-4 text-gray-400" />
                                <span>Terms of Service</span>
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                onClick={() => window.open(`${USER_APP_URL}/privacy`, "_blank", "noopener")}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2 text-xs font-medium text-gray-600"
                            >
                                <ShieldCheck className="mr-2.5 h-4 w-4 text-gray-400" />
                                <span>Privacy Policy</span>
                            </DropdownMenuItem>

                            <DropdownMenuSeparator className="my-1.5" />

                            <DropdownMenuItem
                                onClick={handleSignOut}
                                className="cursor-pointer rounded-xl hover:bg-red-50 text-red-600 py-2.5 text-xs font-semibold"
                            >
                                <LogOut className="mr-2.5 h-4 w-4 text-red-600" />
                                <span>Sign Out</span>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
        </header>
    );
}

/** Shown in the content area while a page's code loads; the header and sidebar stay put. */
function PageLoader() {
    return (
        <div className="flex min-h-[50vh] items-center justify-center">
            <BrandLoader size="sm" />
        </div>
    );
}

function DashboardLayout() {
    return (
        <SidebarProvider defaultOpen={false}>
            <AppSidebar />

            {/* min-w-0 lets this flex child shrink with the window instead of being held wide by carousels and card rows. */}
            <div className="relative w-full min-w-0 min-h-screen bg-[#F8F9FA] text-slate-900 flex flex-col transition-colors">
                {/* Subtle top ambient lighting glow */}
                <div className="pointer-events-none absolute top-0 left-0 right-0 h-96 ambient-glow-amber opacity-70" />

                <DashboardHeader />

                {/* Offset = header height + the top inset the header pads itself with. */}
                <main className="relative z-10 w-full flex-1 mt-[calc(4.5rem+env(safe-area-inset-top,0px))] sm:mt-[calc(5rem+env(safe-area-inset-top,0px))] pb-12">
                    <div className="w-full">
                        <Suspense fallback={<PageLoader />}>
                            <Outlet />
                        </Suspense>
                    </div>
                </main>
            </div>
        </SidebarProvider>
    );
}

function AuthLayout() {
    return (
        <div className="auth-layout">
            <Suspense fallback={<PageLoader />}>
                <Outlet />
            </Suspense>
        </div>
    );
}

// Sets the browser-tab title for the current route; renders nothing.
function RouteTitle() {
    useRouteTitle();
    return null;
}

function PwaOverlayManager() {
    const installPrompt = useInstallPrompt();
    const pwaUpdate = usePwaUpdate();
    const notificationPermission = useNotificationPermission();
    const foregroundNotifications = useForegroundNotifications();

    // Clear home screen icon badge when app is opened or focused
    useEffect(() => {
        const clearBadge = () => {
            if ("clearAppBadge" in navigator) {
                (navigator as any).clearAppBadge().catch(() => {});
            }
        };
        clearBadge();
        window.addEventListener("focus", clearBadge);
        return () => window.removeEventListener("focus", clearBadge);
    }, []);

    return (
        <>
            <Toaster />
            <NetworkStatusBar />
            <PendingCallablesIndicator />

            <InstallPromptSheet
                open={installPrompt.open}
                platform={installPrompt.platform}
                canInstallNatively={installPrompt.canInstallNatively}
                declined={installPrompt.declined}
                onClose={installPrompt.close}
                onInstall={installPrompt.install}
            />

            <UpdatePrompt
                visible={pwaUpdate.needsRefresh}
                onUpdate={pwaUpdate.updateServiceWorker}
                onDismiss={pwaUpdate.dismissUpdate}
            />

            <NotificationPermissionCard
                visible={notificationPermission.showPermissionPrompt}
                onAllow={notificationPermission.requestPermission}
                onDismiss={notificationPermission.dismissPermissionRequest}
                onDismissPermanently={notificationPermission.dismissPromptPermanently}
            />

            <div className="fixed inset-x-4 top-20 z-40 max-h-96 space-y-3 overflow-y-auto pointer-events-none">
                {foregroundNotifications.notifications.map((notification, index) => (
                    <div key={index} className="pointer-events-auto">
                        <NotificationToast
                            notification={notification}
                            onDismiss={() => foregroundNotifications.dismissNotification(index)}
                        />
                    </div>
                ))}
            </div>
        </>
    );
}

/** /field-experts/consultation-details/:id → /bookings/consultations/:id */
function ConsultationDetailsRedirect() {
    const { id } = useParams();
    return <Navigate to={id ? `/bookings/consultations/${id}` : "/field-experts/consultations"} replace />;
}

function App() {
    return (
        <>
            <PwaOverlayManager />
            <Suspense fallback={
                <div className="flex h-dvh justify-center items-center bg-[#FAFAFA]">
                    <BrandLoader size="lg" message="Loading Provider Portal..." />
                </div>
            }>
                <Router>
                    <RouteTitle />
                    <CallProvider>
                        <Routes>
                        {/* Auth routes — a signed-in provider is sent to the app instead */}
                        <Route element={<PublicRoute />}>
                            <Route path={'/'} element={<AuthLayout />}>
                                <Route index element={<SignInPage />} />
                                <Route path={'/sign-up'} element={<SignUpPage />} />
                                <Route path={'/forgot-password'} element={<ForgotPasswordPage />} />
                            </Route>
                        </Route>

                        {/* ================================================================
                            Everything below requires an authenticated Firebase user.
                            Unauthenticated visitors are redirected to "/" (sign-in) with
                            the page they wanted preserved in state.from.
                           ================================================================ */}
                        <Route element={<ProtectedRoute />}>

                        <Route path={'/dashboard'} element={<DashboardLayout />}>
                            <Route index element={<HomePage />} />
                            <Route path={'verify'} element={<VerifyPage />} />
                        </Route>

                        {/* On-demand services are paused for launch (features.ts);
                            the routes stay so the flag can switch them back on. */}
                        <Route element={<FeatureRoute feature="services" />}>
                            <Route path={'/service-provider'} element={<DashboardLayout />}>
                                <Route index element={<ServiceProviderPage />} />
                                <Route path={'/service-provider/service-verification'}>
                                    <Route path={'/service-provider/service-verification/select-services'} element={<SelectServices/>}/>
                                    <Route path={'/service-provider/service-verification/upload-work-proof'} element={<UploadWorkProof/>}/>
                                </Route>
                            </Route>
                        </Route>



                        {/*field expert*/}
                        <Route path={'/field-experts'} element={<DashboardLayout />}>
                            <Route index element={<FieldExpertPage />} />
                            <Route path={'/field-experts/consultations'} element={<AllConsultationsPage />}/>
                            <Route path={'/field-experts/service-verification'}>
                                <Route index element={<SelectExpertise/>}/>
                                <Route path={'/field-experts/service-verification/add-details'} element={<AddDetailsPage/>}/>
                                <Route path={'/field-experts/service-verification/upload-course'} element={<UploadCoursePage/>}/>


                            </Route>
                            <Route path={'/field-experts/course-details/:id'} element={<CourseDetailsPage />}/>
                            {/* Old notification links; the consultation page lives under /bookings. */}
                            <Route path={'/field-experts/consultation-details/:id'} element={<ConsultationDetailsRedirect />}/>
                            <Route path={'/field-experts/service-course'} element={<ServicesCourse />}/>
                            <Route path={'/field-experts/courses'} element={<ServicesCourse />}/>
                            <Route path={'/field-experts/upload-course'} element={<UploadCoursePage />}/>
                            <Route path={'/field-experts/create-consultation'} element={<CreateConsultation />}/>
                            <Route path={'/field-experts/grade-candidate'} element={<GradeCandidatePage />}/>

                        </Route>





                        {/*events*/}
                        <Route path={'/events'} element={<EventCreationProvider><DashboardLayout /></EventCreationProvider>}>
                            <Route index element={<EventPage />} />

                            <Route path={'/events/add-event'}>
                                <Route index element={<AddEvent />}/>
                                <Route path={'/events/add-event/step-2'} element={<AddEventPage2 />}/>
                                <Route path={'/events/add-event/step-3'} element={<AddEventPage3 />}/>
                            </Route>

                            <Route path={'/events/event-details/:id'} element={<EventDetails />}/>
                            <Route path={'/events/check-in-guest'} element={<CheckInGuest />}/>
                            <Route path={'/events/check-in-guest/:id'} element={<CheckInGuest />}/>



                        </Route>



                        {/*bookings route*/}
                        <Route path={'/bookings'} element={<DashboardLayout />}>
                            <Route index element={<BookingsPage/>}/>
                            <Route path={'services/:id'} element={<BookingDetailsPage/>}/>
                            <Route path={'consultations/:id'} element={<ConsultationDetails/>}/>
                            <Route path={'course/:id'} element={<CourseDetails/>}/>
                            <Route path={'grade-candidate'} element={<GradeCandidatePage/>}/>
                            <Route path={'message-client'} element={<MessageClientPage/>}/>
                            <Route path={'consultation-call'} element={<ConsultationCallPage/>}/>
                        </Route>

                        {/* Order aliases so deep-links, notifications, and client URLs never 404 */}
                        <Route path={'/order'} element={<DashboardLayout />}>
                            <Route index element={<Navigate to="/bookings" replace />}/>
                            <Route path={':id'} element={<BookingDetailsPage/>}/>
                        </Route>
                        <Route path={'/orders'} element={<DashboardLayout />}>
                            <Route index element={<Navigate to="/bookings" replace />}/>
                            <Route path={':id'} element={<BookingDetailsPage/>}/>
                        </Route>

                        {/*messages inbox route*/}
                        <Route path={'/messages'} element={<DashboardLayout />}>
                            <Route index element={<MessagesInboxPage/>}/>
                        </Route>

                        {/*notifications route*/}
                        <Route path={'/notifications'} element={<DashboardLayout />}>
                            <Route index element={<NotificationsPage/>}/>
                        </Route>

                        {/*Marketplace store & order fulfillment*/}
                        <Route path={'/marketplace'} element={<DashboardLayout />}>
                            <Route index element={<ProviderProductsPage />} />
                            <Route path={'products'} element={<ProviderProductsPage />} />
                            <Route path={'products/new'} element={<ProviderEditProductPage />} />
                            <Route path={'products/:id/edit'} element={<ProviderEditProductPage />} />
                            <Route path={'orders'} element={<ProviderOrdersPage />} />
                            <Route path={'shipping'} element={<ProviderShippingPage />} />
                            <Route path={'promoters'} element={<ProviderPromotersPage />} />
                            <Route path={'flash-sales'} element={<ProviderFlashSalesPage />} />
                        </Route>








                        {/*wallet route*/}
                        <Route path={'/wallet'} element={<DashboardLayout />}>
                            <Route index element={<WalletPage/>}/>
                            <Route path={'withdraw-funds'} element={<WithdrawFundsPage/>}/>
                            <Route path={'topup-wallet'} element={<TopUpPage/>}/>

                        </Route>


                        {/*settings*/}
                        <Route path={'/settings'} element={<DashboardLayout />}>
                            <Route index element={<SettingsPage/>}/>
                        </Route>

                        {/* payment callback for wallet topup */}
                        <Route path={'/payment/callback'} element={<PaymentCallback />} />

                        </Route>{/* ← end of protected routes */}

                        {/* 404 Route for unmatched provider workspace destinations */}
                        <Route path={'*'} element={<ProviderNotFoundPage />} />
                    </Routes>
                </CallProvider>
            </Router>
            </Suspense>
        </>
    )
}

export default App