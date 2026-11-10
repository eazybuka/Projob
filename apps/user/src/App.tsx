import './App.css'
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { BrowserRouter as Router, Outlet, Route, Routes, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import ProtectedRoute from "@/components/protected-route.tsx";
import PublicRoute from "@/components/public-route.tsx";
import FeatureRoute from "@/components/feature-route.tsx";
import SignIn from "@/page/auth/sign-in.tsx";
import SignUp from "@/page/auth/sign-up.tsx";
import ForgotPassword from "@/page/auth/forgot-password.tsx";
import { Toaster } from "@/components/ui/sonner.tsx";
import { NetworkStatusBar } from "@/components/network/network-status-bar.tsx";
import NotFoundPage from "@/page/not-found/not-found.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader.tsx";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar.tsx";
import { AppSidebar } from "@/components/ui/app-sidebar.tsx";
import { lazy, Suspense } from "react";
import { FaUserCircle, FaWallet, FaUniversity, FaCog, FaGift, FaBullhorn, FaSignOutAlt } from "react-icons/fa";
import {
    RiMenuLine,
    RiCloseLine,
    RiShoppingBag3Fill,
} from "react-icons/ri";
import { Button } from "@/components/ui/button.tsx";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
    DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu.tsx";
import HomePage from "@/page/dashboard/home.tsx";
import Services from "@/page/services/services.tsx";
import ServiceDetails from "@/page/services/service-details.tsx";
import BookServicePage from "@/page/services/book-service.tsx";
import PaymentSummary from "@/page/services/payment-summary.tsx";
import ServiceMatchResult from "@/page/services/service-match-result.tsx";
import EventPage from "@/page/event/event.tsx";
import EventDetailsPage from "@/page/event/event-details.tsx";
import EventCheckoutPage from "@/page/event/event-checkout.tsx";
import EventDetailPage from "@/page/order/event-details.tsx";
import FieldExpertPage from "@/page/field-expert/field-expert.tsx";
import FieldExpertDetails from "@/page/field-expert/field-expert-details.tsx";
import BookConsultationPage from "@/page/field-expert/book-consultation.tsx";
import MessageExpert from "@/page/field-expert/message-expert.tsx";
// Lazy — pulls in the heavy Stream Video SDK only when a call actually starts,
// keeping it out of the main bundle (and the PWA precache).
const ConsultationCall = lazy(() => import("@/page/field-expert/consultation-call.tsx"));
import OrderPage from "@/page/order/order.tsx";
import OrderDetailsPage from "@/page/order/order-details.tsx";
import ConsultationDetails from "@/page/order/consultation details.tsx";
import CoursesPage from "@/page/courses/courses.tsx";
import CourseDetailsPage from "@/page/courses/course-details.tsx";
import CoursePlayerPage from "@/page/courses/course-player.tsx";
import CourseExamPage from "@/page/courses/course-exam.tsx";
import ExamResultPage from "@/page/courses/exam-result.tsx";
import CertificateViewPage from "@/page/courses/certificate-view.tsx";
import MarketplaceHomePage from "@/page/marketplace/marketplace-home.tsx";
import ProductDetailsPage from "@/page/marketplace/product-details.tsx";
import MarketplaceSearchPage from "@/page/marketplace/marketplace-search.tsx";
import MarketplaceCheckoutPage from "@/page/marketplace/marketplace-checkout.tsx";
import ProviderStorefrontPage from "@/page/marketplace/provider-storefront.tsx";
import WishlistPage from "@/page/marketplace/wishlist-page.tsx";
import ProductOrderDetailsPage from "@/page/order/product-order-details.tsx";
import { requestNotificationPermission, listenToForegroundMessages } from '@/services/fcmServices.ts';
import { useAuth } from '@/context/auth-context';
import PaymentCallback from "@/payment/payment.tsx";
import ConsultationMatchResult from "@/page/field-expert/consultation-match-result.tsx";
import WalletPage from "@/page/wallet/wallet.tsx";
import SettingsPage from "@/page/settings/settings.tsx";
import PromotePage from "@/page/promote/promote.tsx";
import PromoterJoinPage from "@/page/promote/promoter-join.tsx";
import { captureRefFromUrl } from "@/lib/promo-ref";
import { CartProvider, useCart } from "@/context/cart-context.tsx";
import { WishlistProvider, useWishlist } from "@/context/wishlist-context.tsx";
import { CartDrawer } from "@/components/cart/CartDrawer.tsx";
import CartPage from "@/page/cart/cart-page.tsx";
import { NotificationDrawer } from "@/components/notifications/notification-drawer.tsx";
import NotificationsPage from "@/page/notifications/notifications.tsx";
import MessagesInboxPage from "@/page/messages/inbox.tsx";
import { useUserConversations } from "@/hooks/use-user-conversations";
import { ShoppingCart, MessageSquare, Heart, Eye, EyeOff } from "lucide-react";
import { useBalanceVisibility } from "@/hooks/use-balance-visibility";
import { CallProvider } from "@/context/call-context.tsx";

import { syncClientLocation } from "@/lib/location-sync.ts";
import { useInstallPrompt } from "@/hooks/use-install-prompt";
import { usePwaUpdate } from "@/hooks/use-pwa-update";
import { useNotificationPermission } from "@/hooks/use-notification-permission";
import { useForegroundNotifications } from "@/hooks/use-foreground-notifications";
import { useNetworkStatus } from "@/hooks/use-network-status";
import { InstallPromptSheet } from "@/components/pwa/install-prompt-sheet";
import { UpdatePrompt } from "@/components/pwa/update-prompt";
import { NotificationPermissionCard } from "@/components/pwa/notification-permission-card";
import { NotificationToast } from "@/components/pwa/notification-toast";
import { OfflineIndicator } from "@/components/pwa/offline-indicator";
import { PendingCallablesIndicator } from "@/components/pwa/pending-callables-indicator";
import { useUserProfile } from "@/hooks/use-user-profile";
import { useRouteTitle } from "@/hooks/use-route-title";

function DashboardHeader() {
    const { user, signOut } = useAuth();
    const { totalActiveCount, hasAcceptedUnpaid, openCart } = useCart();
    const { wishlistCount } = useWishlist();
    const { unreadCount: unreadMessagesCount } = useUserConversations();
    const navigate = useNavigate();

    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const { displayName, photo: avatarSrc } = useUserProfile("User");
    const { hidden: balanceHidden, toggle: toggleBalance } = useBalanceVisibility();

    useEffect(() => {
        if (!user?.uid) return;

        // Request notification permission and get FCM token
        requestNotificationPermission(user.uid);
        listenToForegroundMessages(navigate);

        // Optimally synchronize GPS location in the background
        syncClientLocation({ userId: user.uid }).catch(() => {});

        // Live Wallet balance listener
        const unsubWallet = onSnapshot(doc(db, "wallets", user.uid), (snap) => {
            if (snap.exists()) {
                setWalletBalance(Number(snap.data()?.balance) || 0);
            } else {
                setWalletBalance(0);
            }
        });


        return () => {
            unsubWallet();
        };
    }, [user?.uid]);

    const { open, toggleSidebar, isMobile } = useSidebar();
    const isActuallyOpen = isMobile ? false : open;

    const handleProfileClick = () => {
        navigate("/settings?tab=profile");
    };

    const handleWalletClick = () => {
        navigate("/wallet");
    };

    const handleBanksClick = () => {
        navigate("/settings?tab=banks");
    };

    const handleSettingsClick = () => {
        navigate("/settings?tab=account");
    };

    const handleReferClick = () => {
        navigate("/settings?tab=refer");
    };

    const handleSignOut = async () => {
        try {
            await signOut();
            toast.success("Signed out");
            navigate("/", { replace: true });
        } catch (e: any) {
            console.error("Error signing out:", e);
            toast.error(e?.message || "Failed to sign out. Please try again.");
        }
    };


    return (
        <header className="fixed top-0 right-0 left-0 z-40 w-full border-b border-slate-200/80 bg-white/90 backdrop-blur-md supports-[backdrop-filter]:bg-white/75 shadow-xs transition-all">
            <div className="flex h-14 sm:h-16 items-center justify-between px-2.5 sm:px-4 md:px-6">
                {/* Left side - Hamburger & Logo */}
                <div className="flex items-center gap-1.5 sm:gap-3 shrink-0">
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

                    {/* App Title & Logo */}
                    <div
                        onClick={() => navigate("/dashboard")}
                        className="flex items-center gap-1.5 sm:gap-2 cursor-pointer group select-none shrink-0"
                    >
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-gradient-to-br from-[#FFDB58] via-amber-400 to-yellow-500 flex items-center justify-center shadow-xs group-hover:scale-105 transition-transform duration-200 shrink-0">
                            <RiShoppingBag3Fill className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-950" />
                        </div>
                        <div className="flex items-center gap-1.5 sm:gap-2">
                            <span className="text-sm sm:text-lg font-black tracking-tight text-gray-900 group-hover:text-amber-600 transition-colors">
                                EazyBuka
                            </span>
                            <span className="hidden sm:inline-block text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-amber-100/80 text-amber-900 border border-amber-200">
                                Portal
                            </span>
                        </div>
                    </div>
                </div>

                {/* Right side - Live Wallet pill & User Profile Dropdown */}
                <div className="flex items-center gap-1 sm:gap-2 md:gap-2.5 shrink-0">
                    {/* Live Wallet Chip */}
                    <div className="flex items-center rounded-full bg-amber-50/90 border border-amber-200/90 text-gray-950 text-[11px] sm:text-xs font-semibold shadow-2xs hover:shadow-xs transition-all shrink-0">
                        <button
                            onClick={handleWalletClick}
                            className="flex items-center gap-1 sm:gap-1.5 pl-2 sm:pl-3 pr-1 py-1 sm:py-1.5 rounded-l-full hover:bg-amber-100 transition-colors cursor-pointer active:scale-[0.98]"
                            title="View wallet & balance"
                        >
                            <span className="hidden sm:inline-block w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                            <FaWallet className="text-amber-600 w-3 h-3 sm:w-3.5 sm:h-3.5 shrink-0" />
                            <span className="font-bold whitespace-nowrap text-[11px] sm:text-xs max-w-[75px] sm:max-w-none truncate">
                                {walletBalance === null ? "..." : balanceHidden ? "₦••••" : `₦${walletBalance.toLocaleString("en-NG")}`}
                            </span>
                        </button>
                        <button
                            onClick={toggleBalance}
                            className="flex items-center pl-1 pr-2 sm:pr-2.5 py-1 sm:py-1.5 rounded-r-full text-amber-700 hover:bg-amber-100 transition-colors cursor-pointer"
                            title={balanceHidden ? "Show balance" : "Hide balance"}
                            aria-label={balanceHidden ? "Show balance" : "Hide balance"}
                            aria-pressed={balanceHidden}
                        >
                            {balanceHidden
                                ? <EyeOff className="w-3 h-3 sm:w-3.5 sm:h-3.5" />
                                : <Eye className="w-3 h-3 sm:w-3.5 sm:h-3.5" />}
                        </button>
                    </div>

                    {/* Cart Trigger with Live Counter & Alert Indicator */}
                    <button
                        onClick={openCart}
                        className="relative flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-amber-50/90 hover:bg-amber-100 border border-amber-200/90 text-gray-900 transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95 shrink-0"
                        title="Open Cart & Pending Checkouts"
                        aria-label="Open Cart"
                    >
                        <ShoppingCart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-gray-800" />
                        {totalActiveCount > 0 && (
                            <span
                                className={`absolute -top-1 -right-1 flex items-center justify-center min-w-[16px] sm:min-w-[18px] h-[16px] sm:h-[18px] px-1 text-[9px] sm:text-[10px] font-black rounded-full text-white shadow-xs ${
                                    hasAcceptedUnpaid ? "bg-red-500 animate-pulse" : "bg-amber-600"
                                }`}
                            >
                                {totalActiveCount}
                            </span>
                        )}
                    </button>

                    {/* Wishlist / Saved Items Trigger - visible on md+ screens to preserve mobile header space and prevent pushing profile icon out */}
                    <button
                        onClick={() => navigate("/marketplace/wishlist")}
                        className="relative hidden md:flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-rose-50/90 hover:bg-rose-100 border border-rose-200/90 text-rose-600 transition-all cursor-pointer shadow-2xs hover:scale-105 active:scale-95 shrink-0"
                        title="Saved Items / Wishlist"
                        aria-label="Saved Items"
                    >
                        <Heart className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-rose-600" />
                        {wishlistCount > 0 && (
                            <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-[16px] sm:min-w-[18px] h-[16px] sm:h-[18px] px-1 text-[9px] sm:text-[10px] font-black rounded-full text-white bg-rose-500 shadow-xs">
                                {wishlistCount}
                            </span>
                        )}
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
                        {unreadMessagesCount > 0 && (
                            <span className="absolute -top-1 -right-1 flex items-center justify-center min-w-[16px] sm:min-w-[18px] h-[16px] sm:h-[18px] px-1 text-[9px] sm:text-[10px] font-black rounded-full text-white bg-red-500 animate-pulse shadow-xs">
                                {unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}
                            </span>
                        )}
                    </button>

                    {/* Quick navigation link */}
                    <button
                        onClick={() => navigate("/order")}
                        className="hidden md:flex items-center px-3 py-1.5 rounded-lg text-xs font-semibold text-gray-700 hover:text-gray-900 hover:bg-gray-100/80 transition-colors cursor-pointer"
                    >
                        My Bookings
                    </button>

                    {/* User Profile Menu Dropdown */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <button
                                className="flex items-center gap-1 sm:gap-2 p-0.5 sm:px-2 sm:py-1 rounded-full hover:bg-gray-100 border border-transparent hover:border-gray-200 transition-all cursor-pointer focus:outline-hidden shrink-0"
                                aria-label="User menu"
                            >
                                <div className="relative shrink-0">
                                    <img
                                        src={avatarSrc}
                                        alt={displayName}
                                        className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover ring-1.5 sm:ring-2 ring-amber-300"
                                    />
                                    <span className="absolute bottom-0 right-0 w-2 h-2 sm:w-2.5 sm:h-2.5 bg-emerald-500 rounded-full border-2 border-white" />
                                </div>
                                <span className="hidden lg:inline text-xs font-bold text-gray-800 max-w-[90px] truncate">
                                    {displayName}
                                </span>
                            </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-60 p-2 shadow-xl border border-slate-200/80 rounded-2xl bg-white animate-in fade-in slide-in-from-top-2 duration-150">
                            <div className="px-3 py-2.5 mb-1.5 bg-gradient-to-r from-amber-50/80 via-yellow-50/60 to-amber-50/40 rounded-xl border border-amber-100">
                                <p className="font-bold text-sm text-gray-950 truncate">{displayName}</p>
                                <p className="text-xs text-gray-500 truncate">{user?.email}</p>
                            </div>

                            <DropdownMenuItem
                                onClick={handleProfileClick}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <FaUserCircle className="mr-2.5 h-4 w-4 text-blue-600" />
                                <span>Profile & Identity</span>
                            </DropdownMenuItem>

                            {/* Wishlist option in dropdown for easy mobile access */}
                            <DropdownMenuItem
                                onClick={() => navigate("/marketplace/wishlist")}
                                className="cursor-pointer rounded-xl hover:bg-rose-50/80 py-2.5 text-xs font-medium text-gray-800"
                            >
                                <Heart className="mr-2.5 h-4 w-4 text-rose-500" />
                                <span className="flex-1">Saved Items (Wishlist)</span>
                                {wishlistCount > 0 && (
                                    <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-600">
                                        {wishlistCount}
                                    </span>
                                )}
                            </DropdownMenuItem>

                            <DropdownMenuItem
                                onClick={handleWalletClick}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <FaWallet className="mr-2.5 h-4 w-4 text-emerald-600" />
                                <span>Wallet & Balance</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                                onClick={handleBanksClick}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <FaUniversity className="mr-2.5 h-4 w-4 text-purple-600" />
                                <span>Connected Bank Accounts</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                                onClick={handleSettingsClick}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <FaCog className="mr-2.5 h-4 w-4 text-gray-600" />
                                <span>Account Settings</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                                onClick={handleReferClick}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <FaGift className="mr-2.5 h-4 w-4 text-amber-600" />
                                <span>Refer and Earn</span>
                            </DropdownMenuItem>

                            <DropdownMenuItem
                                onClick={() => navigate("/promote")}
                                className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                            >
                                <FaBullhorn className="mr-2.5 h-4 w-4 text-amber-600" />
                                <span>Promoter Dashboard</span>
                            </DropdownMenuItem>

                            <DropdownMenuSeparator className="my-1.5" />

                            <DropdownMenuItem
                                onClick={handleSignOut}
                                className="cursor-pointer rounded-xl hover:bg-red-50 text-red-600 py-2.5 text-xs font-semibold"
                            >
                                <FaSignOutAlt className="mr-2.5 h-4 w-4 text-red-600" />
                                <span>Sign Out</span>
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>
        </header>
    );
}

function DashboardLayout() {
    return (
        <SidebarProvider defaultOpen={false}>
            <AppSidebar />
            <CartDrawer />

            {/* min-w-0 lets this flex child shrink with the window instead of being held wide by carousels and card rows. */}
            <div className="relative w-full min-w-0 min-h-screen bg-[#F8F9FA] text-slate-900 flex flex-col transition-colors">
                {/* Subtle top ambient lighting glow */}
                <div className="pointer-events-none absolute top-0 left-0 right-0 h-96 ambient-glow-amber opacity-70" />

                <DashboardHeader />

                <main className="relative z-10 w-full flex-1 mt-18 sm:mt-20 pb-12">
                    <div className="w-full">
                        <Outlet />
                    </div>
                </main>
            </div>
        </SidebarProvider>
    );
}

function AuthLayout() {
    return (
        <div className="auth-layout">
            <Outlet />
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
    const networkStatus = useNetworkStatus();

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
            <OfflineIndicator isOnline={networkStatus.isOnline} />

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

            <PendingCallablesIndicator />
        </>
    );
}

// A promoter's share link (?ref=CODE) is remembered before any redirect, such
// as to sign-in, drops the query string.
captureRefFromUrl();

function App() {
    return (
        <>
            <PwaOverlayManager />
            <Suspense fallback={
                <div className="flex h-screen justify-center items-center bg-[#FAFAFA]">
                    <BrandLoader size="lg" message="Loading EazyBuka Portal..." />
                </div>
            }>
                <CartProvider>
                    <WishlistProvider>
                        <Router>
                            <RouteTitle />
                            <CallProvider>
                                <Routes>
                                    {/* Public auth routes — a signed-in user is sent to the app instead */}
                                    <Route element={<PublicRoute />}>
                                        <Route path={'/'} element={<AuthLayout />}>
                                            <Route index element={<SignIn />} />
                                            <Route path={'/sign-up'} element={<SignUp />} />
                                            <Route path={'/forgot-password'} element={<ForgotPassword />} />
                                        </Route>
                                    </Route>


                                    {/* Protected routes — require an authenticated Firebase user */}
                                    <Route element={<ProtectedRoute />}>
                                        <Route path={'/dashboard'} element={<DashboardLayout />}>
                                            <Route index element={<HomePage/>} />
                                        </Route>

                                        <Route path={'/cart'} element={<DashboardLayout />}>
                                            <Route index element={<CartPage />} />
                                        </Route>


                                        {/* On-demand services are paused for launch (features.ts);
                                            the routes stay so the flag can switch them back on. */}
                                        <Route element={<FeatureRoute feature="services" />}>
                                            <Route path={'/services'} element={<DashboardLayout />}>
                                                <Route index element={<Services/>} />
                                                <Route path={'book-service'} element={<BookServicePage/>}/>
                                                <Route path={'payment-summary'} element={<PaymentSummary/>}/>
                                                <Route path={'payment-summary/:id'} element={<PaymentSummary/>}/>
                                                <Route path={'match-result/:id'} element={<ServiceMatchResult/>}/>
                                                <Route path={'service/:id'} element={<ServiceDetails/>}/>
                                            </Route>
                                        </Route>


                                        <Route path={'/events'} element={<DashboardLayout />}>
                                            <Route index element={<EventPage/>} />
                                            <Route path={':id'} element={<EventDetailsPage/>}/>
                                            <Route path={'checkout/:id'} element={<EventCheckoutPage/>}/>
                                        </Route>


                                        <Route path= {'/payment/callback'} element={<DashboardLayout />}>
                                            <Route index element={<PaymentCallback/>} />
                                        </Route>


                                        <Route path={'/field-experts'} element={<DashboardLayout />}>
                                            <Route index element={<FieldExpertPage/>} />
                                            <Route path={':id'} element={<FieldExpertDetails/>}/>
                                            <Route path={'book-consultation'} element={<BookConsultationPage/>}/>
                                            <Route path={'message-expert'} element={<MessageExpert/>}/>
                                            <Route path={'match-result/:id'} element={<ConsultationMatchResult/>}/>
                                        </Route>

                                        {/* Bare full-screen route (no DashboardLayout chrome) so the
                                            Stream video call renders edge-to-edge like the provider app. */}
                                        <Route path={'/field-experts/consultation-call'} element={<ConsultationCall/>}/>


                                        <Route path={'/marketplace'} element={<DashboardLayout />}>
                                            <Route index element={<MarketplaceHomePage />} />
                                            <Route path={'search'} element={<MarketplaceSearchPage />} />
                                            <Route path={'product/:id'} element={<ProductDetailsPage />} />
                                            <Route path={'checkout'} element={<MarketplaceCheckoutPage />} />
                                            <Route path={'store/:providerId'} element={<ProviderStorefrontPage />} />
                                            <Route path={'wishlist'} element={<WishlistPage />} />
                                        </Route>

                                    {/* Promoters (spec 0007): apply, or the dashboard once approved.
                                        The public "Become a promoter" page, /promote/join, is below. */}
                                    <Route path={'/promote'} element={<DashboardLayout />}>
                                        <Route index element={<PromotePage />} />
                                    </Route>

                                    <Route path={'/order'} element={<DashboardLayout />}>
                                        <Route index element={<OrderPage/>} />
                                        <Route path={':id'} element={<OrderDetailsPage/>}/>
                                        <Route path={'product/:id'} element={<ProductOrderDetailsPage/>}/>
                                        <Route path={'event/:id'} element={<EventDetailPage/>}/>
                                        <Route path={'consultation/:id'} element={<ConsultationDetails/>}/>
                                    </Route>

                                    {/* Order aliases for plural /orders and provider-compatible /bookings */}
                                    <Route path={'/orders'} element={<DashboardLayout />}>
                                        <Route index element={<OrderPage/>} />
                                        <Route path={':id'} element={<OrderDetailsPage/>}/>
                                        <Route path={'product/:id'} element={<ProductOrderDetailsPage/>}/>
                                        <Route path={'event/:id'} element={<EventDetailPage/>}/>
                                        <Route path={'consultation/:id'} element={<ConsultationDetails/>}/>
                                    </Route>
                                    <Route path={'/bookings'} element={<DashboardLayout />}>
                                        <Route path={'services/:id'} element={<OrderDetailsPage/>}/>
                                        <Route path={'consultations/:id'} element={<ConsultationDetails/>}/>
                                    </Route>

                                    <Route path={'/notifications'} element={<DashboardLayout />}>
                                        <Route index element={<NotificationsPage/>} />
                                    </Route>

                                    <Route path={'/messages'} element={<DashboardLayout />}>
                                        <Route index element={<MessagesInboxPage/>} />
                                    </Route>

                                    <Route path={'/wallet'} element={<DashboardLayout />}>
                                        <Route index element={<WalletPage/>} />
                                    </Route>

                                    <Route path={'/settings'} element={<DashboardLayout />}>
                                        <Route index element={<SettingsPage/>} />
                                    </Route>


                                    <Route path={'/courses'} element={<DashboardLayout />}>
                                        <Route index element={<CoursesPage/>} />
                                        <Route path={':id'} element={<CourseDetailsPage/>}/>
                                    </Route>

                                    {/* Full-bleed course classroom, exam & certificate routes */}
                                    <Route path={'/courses/:id/learn'} element={<CoursePlayerPage />} />
                                    <Route path={'/courses/:id/exam'} element={<CourseExamPage />} />
                                    <Route path={'/courses/:id/exam/result'} element={<ExamResultPage />} />
                                    <Route path={'/courses/:id/certificate'} element={<CertificateViewPage />} />
                                    <Route path={'/verify-certificate/:id'} element={<CertificateViewPage />} />
                                </Route>

                                {/* Public verification fallback */}
                                <Route path={'/verify-certificate/:id'} element={<CertificateViewPage />} />

                                {/* Public "Become a promoter" page, signed in or out (spec 0007 §4.1) */}
                                <Route path={'/promote/join'} element={<PromoterJoinPage />} />

                                {/* 404 Route for unmatched destinations */}
                                <Route path={'*'} element={<NotFoundPage />} />

                            </Routes>
                        </CallProvider>
                    </Router>
                </WishlistProvider>
            </CartProvider>
        </Suspense>
        </>
    )
}

export default App