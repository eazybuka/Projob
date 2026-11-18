import './App.css'
import { REFERRALS_ENABLED } from "@/lib/features";
import { lazyPage } from "@/lib/lazy-page";
import { useEffect, useState } from "react";
import { doc, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { BrowserRouter as Router, Link, Navigate, Outlet, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { returnStateFor, SIGN_IN_PATH, SIGN_UP_PATH } from "@/lib/return-to";
import { AuthPromptProvider } from "@/context/auth-prompt-context";
import { toast } from "sonner";
import ProtectedRoute from "@/components/protected-route.tsx";
import PublicRoute from "@/components/public-route.tsx";
import FeatureRoute from "@/components/feature-route.tsx";
import { Toaster } from "@/components/ui/sonner.tsx";
import { NetworkStatusBar } from "@/components/network/network-status-bar.tsx";
import { BrandLoader } from "@/components/auth/BrandLoader.tsx";
import { SidebarProvider, useSidebar } from "@/components/ui/sidebar.tsx";
import { AppSidebar } from "@/components/ui/app-sidebar.tsx";
import { Suspense } from "react";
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
    DropdownMenuLabel,
} from "@/components/ui/dropdown-menu.tsx";
// Lazy — pulls in the heavy Stream Video SDK only when a call actually starts,
// keeping it out of the main bundle (and the PWA precache).
const ConsultationCall = lazyPage(() => import("@/page/field-expert/consultation-call.tsx"));

// Pages load when they're first opened (PERF-02): the first visit downloaded every page.
const SignIn = lazyPage(() => import("@/page/auth/sign-in.tsx"));
const SignUp = lazyPage(() => import("@/page/auth/sign-up.tsx"));
const ForgotPassword = lazyPage(() => import("@/page/auth/forgot-password.tsx"));
const NotFoundPage = lazyPage(() => import("@/page/not-found/not-found.tsx"));
const HomePage = lazyPage(() => import("@/page/dashboard/home.tsx"));
const Services = lazyPage(() => import("@/page/services/services.tsx"));
const ServiceDetails = lazyPage(() => import("@/page/services/service-details.tsx"));
const BookServicePage = lazyPage(() => import("@/page/services/book-service.tsx"));
const PaymentSummary = lazyPage(() => import("@/page/services/payment-summary.tsx"));
const ServiceMatchResult = lazyPage(() => import("@/page/services/service-match-result.tsx"));
const EventPage = lazyPage(() => import("@/page/event/event.tsx"));
const EventDetailsPage = lazyPage(() => import("@/page/event/event-details.tsx"));
const EventCheckoutPage = lazyPage(() => import("@/page/event/event-checkout.tsx"));
const EventDetailPage = lazyPage(() => import("@/page/order/event-details.tsx"));
const FieldExpertPage = lazyPage(() => import("@/page/field-expert/field-expert.tsx"));
const FieldExpertDetails = lazyPage(() => import("@/page/field-expert/field-expert-details.tsx"));
const BookConsultationPage = lazyPage(() => import("@/page/field-expert/book-consultation.tsx"));
const MessageExpert = lazyPage(() => import("@/page/field-expert/message-expert.tsx"));
const OrderPage = lazyPage(() => import("@/page/order/order.tsx"));
const PrivacyPage = lazyPage(() => import("@/page/legal/privacy.tsx"));
const HelpPage = lazyPage(() => import("@/page/legal/help.tsx"));
const TermsPage = lazyPage(() => import("@/page/legal/terms.tsx"));
const OrderDetailsPage = lazyPage(() => import("@/page/order/order-details.tsx"));
const ConsultationDetails = lazyPage(() => import("@/page/order/consultation details.tsx"));
const CoursesPage = lazyPage(() => import("@/page/courses/courses.tsx"));
const CourseDetailsPage = lazyPage(() => import("@/page/courses/course-details.tsx"));
const CoursePlayerPage = lazyPage(() => import("@/page/courses/course-player.tsx"));
const CourseExamPage = lazyPage(() => import("@/page/courses/course-exam.tsx"));
const ExamResultPage = lazyPage(() => import("@/page/courses/exam-result.tsx"));
const CertificateViewPage = lazyPage(() => import("@/page/courses/certificate-view.tsx"));
const MarketplaceHomePage = lazyPage(() => import("@/page/marketplace/marketplace-home.tsx"));
const ProductDetailsPage = lazyPage(() => import("@/page/marketplace/product-details.tsx"));
const MarketplaceSearchPage = lazyPage(() => import("@/page/marketplace/marketplace-search.tsx"));
const MarketplaceCheckoutPage = lazyPage(() => import("@/page/marketplace/marketplace-checkout.tsx"));
const ProviderProfilePage = lazyPage(() => import("@/page/provider/provider-profile.tsx"));
const WishlistPage = lazyPage(() => import("@/page/marketplace/wishlist-page.tsx"));
const ProductOrderDetailsPage = lazyPage(() => import("@/page/order/product-order-details.tsx"));
const PaymentCallback = lazyPage(() => import("@/payment/payment.tsx"));
const ConsultationMatchResult = lazyPage(() => import("@/page/field-expert/consultation-match-result.tsx"));
const WalletPage = lazyPage(() => import("@/page/wallet/wallet.tsx"));
const SettingsPage = lazyPage(() => import("@/page/settings/settings.tsx"));
const PromotePage = lazyPage(() => import("@/page/promote/promote.tsx"));
const PromoterJoinPage = lazyPage(() => import("@/page/promote/promoter-join.tsx"));
const CartPage = lazyPage(() => import("@/page/cart/cart-page.tsx"));
const NotificationsPage = lazyPage(() => import("@/page/notifications/notifications.tsx"));
const MessagesInboxPage = lazyPage(() => import("@/page/messages/inbox.tsx"));
import { requestNotificationPermission, listenToForegroundMessages } from '@/services/fcmServices.ts';
import { useAuth } from '@/context/auth-context';
import { captureRefFromUrl } from "@/lib/promo-ref";
import { providerProfilePath } from "@/lib/provider-profile";
import { CartProvider, useCart } from "@/context/cart-context.tsx";
import { WishlistProvider, useWishlist } from "@/context/wishlist-context.tsx";
import { CartDrawer } from "@/components/cart/CartDrawer.tsx";
import { NotificationDrawer } from "@/components/notifications/notification-drawer.tsx";
import { useUserConversations } from "@/hooks/use-user-conversations";
import { ShoppingCart, MessageSquare, Heart, Eye, EyeOff, LifeBuoy, FileText, ShieldCheck } from "lucide-react";
import { useBalanceVisibility } from "@/hooks/use-balance-visibility";
import { GlobalSearch, SearchBar, SearchIconButton } from "@/components/search/global-search";
import { CallProvider } from "@/context/call-context.tsx";

import { syncClientLocation } from "@/lib/location-sync.ts";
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

// Shared look for the header's round icon buttons and their count badges.
const HEADER_ICON_BUTTON =
    "relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400";
const HEADER_BADGE =
    "absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white";

/** Header actions for visitors browsing without an account. */
function GuestHeaderActions() {
    const navigate = useNavigate();
    const location = useLocation();
    const { cartCount, openCart } = useCart();
    const state = returnStateFor(location);

    return (
        <>
            {/* Guests keep a cart on this device; checkout asks them to sign in. */}
            <button
                onClick={openCart}
                className={HEADER_ICON_BUTTON}
                title="Cart"
                aria-label="Open Cart"
            >
                <ShoppingCart className="h-[18px] w-[18px]" />
                {cartCount > 0 && (
                    <span className={`${HEADER_BADGE} bg-amber-600`}>{cartCount > 9 ? "9+" : cartCount}</span>
                )}
            </button>
            <Button
                variant="ghost"
                onClick={() => navigate(SIGN_IN_PATH, { state })}
                className="hidden sm:inline-flex h-9 rounded-full px-3 text-xs font-bold text-gray-800 hover:bg-gray-100 cursor-pointer"
            >
                Sign in
            </Button>
            {/* Phones get one button; the sign-in page links to sign-up. */}
            <Button
                onClick={() => navigate(SIGN_IN_PATH, { state })}
                className="sm:hidden ml-1 h-9 rounded-full bg-[#FFDB58] hover:bg-[#f5cf3f] px-3 text-xs font-bold text-gray-950 cursor-pointer"
            >
                Sign in
            </Button>
            <Button
                onClick={() => navigate(SIGN_UP_PATH, { state })}
                className="hidden sm:inline-flex ml-1 h-9 rounded-full bg-[#FFDB58] hover:bg-[#f5cf3f] px-4 text-xs font-bold text-gray-950 cursor-pointer"
            >
                Sign up free
            </Button>
        </>
    );
}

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
            navigate("/sign-in", { replace: true });
        } catch (e: any) {
            console.error("Error signing out:", e);
            toast.error(e?.message || "Failed to sign out. Please try again.");
        }
    };


    const balanceLabel = walletBalance === null ? "…" : balanceHidden ? "₦••••" : `₦${walletBalance.toLocaleString("en-NG")}`;

    return (
        <header className="pt-safe-0 px-safe fixed top-0 right-0 left-0 z-40 w-full border-b border-slate-200/80 bg-white/90 backdrop-blur-md supports-[backdrop-filter]:bg-white/75">
            <div className="flex h-14 sm:h-16 items-center justify-between gap-2 px-2 sm:px-4 md:px-6">
                {/* Left: menu toggle and brand */}
                <div className="flex min-w-0 items-center gap-1 sm:gap-2">
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={toggleSidebar}
                        className="h-9 w-9 shrink-0 rounded-full text-gray-700 hover:bg-gray-100 cursor-pointer"
                        aria-label={isActuallyOpen ? "Close sidebar" : "Open sidebar"}
                    >
                        {isActuallyOpen ? <RiCloseLine className="h-5 w-5" /> : <RiMenuLine className="h-5 w-5" />}
                    </Button>

                    <Link to="/dashboard" className="flex min-w-0 items-center gap-2 rounded-lg select-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#FFDB58] to-amber-400">
                            <RiShoppingBag3Fill className="h-4 w-4 text-gray-950" />
                        </span>
                        {/* Wordmark drops on the narrowest phones so the actions keep their room. */}
                        <span className="hidden min-[360px]:inline truncate text-base sm:text-lg font-black tracking-tight text-gray-900">
                            EazyBuka
                        </span>
                    </Link>
                </div>

                <SearchBar />

                {/* Right: search (phones), wallet, cart, saved, notifications, messages, account */}
                <div className="flex shrink-0 items-center gap-0.5 sm:gap-1.5">
                    <SearchIconButton className={HEADER_ICON_BUTTON} />
                    {user ? (
                        <>
                        {/* Wallet chip from tablet up; on phones the balance lives in the account menu and on the dashboard. */}
                        <div className="mr-1 hidden sm:flex items-center rounded-full border border-amber-200 bg-amber-50 text-xs font-semibold text-gray-950">
                            <button
                                onClick={handleWalletClick}
                                className="flex items-center gap-1.5 rounded-l-full py-1.5 pl-3 pr-1 hover:bg-amber-100 transition-colors cursor-pointer"
                                title="View wallet"
                            >
                                <FaWallet className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                                <span className="whitespace-nowrap font-bold tabular-nums">{balanceLabel}</span>
                            </button>
                            <button
                                onClick={toggleBalance}
                                className="flex items-center rounded-r-full py-1.5 pl-1 pr-2.5 text-amber-700 hover:bg-amber-100 transition-colors cursor-pointer"
                                title={balanceHidden ? "Show balance" : "Hide balance"}
                                aria-label={balanceHidden ? "Show balance" : "Hide balance"}
                                aria-pressed={balanceHidden}
                            >
                                {balanceHidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            </button>
                        </div>

                        <button
                            onClick={openCart}
                            className={HEADER_ICON_BUTTON}
                            title="Cart"
                            aria-label="Open Cart"
                        >
                            <ShoppingCart className="h-[18px] w-[18px]" />
                            {totalActiveCount > 0 && (
                                <span className={`${HEADER_BADGE} ${hasAcceptedUnpaid ? "bg-red-500" : "bg-amber-600"}`}>
                                    {totalActiveCount > 9 ? "9+" : totalActiveCount}
                                </span>
                            )}
                        </button>

                        <button
                            onClick={() => navigate("/marketplace/wishlist")}
                            className={`${HEADER_ICON_BUTTON} hidden md:flex`}
                            title="Saved items"
                            aria-label="Saved Items"
                        >
                            <Heart className="h-[18px] w-[18px]" />
                            {wishlistCount > 0 && (
                                <span className={`${HEADER_BADGE} bg-rose-500`}>{wishlistCount > 9 ? "9+" : wishlistCount}</span>
                            )}
                        </button>

                        <NotificationDrawer />

                        <button
                            onClick={() => navigate("/messages")}
                            className={HEADER_ICON_BUTTON}
                            title="Messages"
                            aria-label="Messages"
                        >
                            <MessageSquare className="h-[18px] w-[18px]" />
                            {unreadMessagesCount > 0 && (
                                <span className={`${HEADER_BADGE} bg-red-500`}>{unreadMessagesCount > 9 ? "9+" : unreadMessagesCount}</span>
                            )}
                        </button>

                        <button
                            onClick={() => navigate("/order")}
                            className="hidden lg:flex items-center rounded-full px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-100 hover:text-gray-900 transition-colors cursor-pointer"
                        >
                            My Orders
                        </button>

                        {/* Account menu */}
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <button
                                    className="ml-0.5 flex shrink-0 items-center gap-2 rounded-full p-0.5 lg:py-1 lg:pl-1 lg:pr-3 hover:bg-gray-100 transition-colors cursor-pointer focus:outline-hidden focus-visible:ring-2 focus-visible:ring-amber-400"
                                    aria-label="User menu"
                                >
                                    <img
                                        src={avatarSrc}
                                        alt=""
                                        className="h-8 w-8 rounded-full object-cover ring-2 ring-amber-300"
                                    />
                                    <span className="hidden lg:inline max-w-[96px] truncate text-xs font-bold text-gray-800">
                                        {displayName}
                                    </span>
                                </button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-60 p-2 shadow-xl border border-slate-200/80 rounded-2xl bg-white animate-in fade-in slide-in-from-top-2 duration-150">
                                <div className="px-3 py-2.5 mb-1.5 bg-gradient-to-r from-amber-50/80 via-yellow-50/60 to-amber-50/40 rounded-xl border border-amber-100">
                                    <p className="font-bold text-sm text-gray-950 truncate">{displayName}</p>
                                    <p className="text-xs text-gray-500 truncate">{user?.email}</p>
                                </div>

                                {/* Phones have no wallet chip in the bar, so the balance (still respecting the hide toggle) sits here. */}
                                <div className="sm:hidden mb-1.5 flex items-center justify-between rounded-xl border border-amber-100 px-3 py-2">
                                    <button onClick={handleWalletClick} className="flex items-center gap-2 text-left cursor-pointer">
                                        <FaWallet className="h-4 w-4 text-amber-600" />
                                        <span>
                                            <span className="block text-[10px] text-gray-500">Wallet balance</span>
                                            <span className="block text-sm font-bold tabular-nums text-gray-950">{balanceLabel}</span>
                                        </span>
                                    </button>
                                    <button
                                        onClick={toggleBalance}
                                        className="rounded-full p-1.5 text-amber-700 hover:bg-amber-50 cursor-pointer"
                                        aria-label={balanceHidden ? "Show balance" : "Hide balance"}
                                        aria-pressed={balanceHidden}
                                    >
                                        {balanceHidden ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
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

                                {REFERRALS_ENABLED && <DropdownMenuItem
                                    onClick={handleReferClick}
                                    className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                                >
                                    <FaGift className="mr-2.5 h-4 w-4 text-amber-600" />
                                    <span>Refer and Earn</span>
                                </DropdownMenuItem>}

                                <DropdownMenuItem
                                    onClick={() => navigate("/promote")}
                                    className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2.5 text-xs font-medium"
                                >
                                    <FaBullhorn className="mr-2.5 h-4 w-4 text-amber-600" />
                                    <span>Promoter Dashboard</span>
                                </DropdownMenuItem>

                                <DropdownMenuSeparator className="my-1.5" />
                                <DropdownMenuLabel className="px-2 pt-1 pb-1 text-[10px] font-semibold uppercase tracking-wider text-gray-400">Help &amp; legal</DropdownMenuLabel>
                                <DropdownMenuItem
                                    onClick={() => navigate("/help")}
                                    className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2 text-xs font-medium text-gray-600"
                                >
                                    <LifeBuoy className="mr-2.5 h-4 w-4 text-gray-400" />
                                    <span>Help Center</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => navigate("/terms")}
                                    className="cursor-pointer rounded-xl hover:bg-amber-50/80 py-2 text-xs font-medium text-gray-600"
                                >
                                    <FileText className="mr-2.5 h-4 w-4 text-gray-400" />
                                    <span>Terms of Service</span>
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                    onClick={() => navigate("/privacy")}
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
                                    <FaSignOutAlt className="mr-2.5 h-4 w-4 text-red-600" />
                                    <span>Sign Out</span>
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                        </>
                    ) : (
                        <GuestHeaderActions />
                    )}
                </div>
            </div>
            <GlobalSearch />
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
            <CartDrawer />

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
/** Old store links (/marketplace/store/:id) open the provider's profile on its Products tab. */
function StoreRedirect() {
    const { providerId = "" } = useParams<{ providerId: string }>();
    return <Navigate to={providerProfilePath(providerId, "products")} replace />;
}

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
                <div className="flex h-dvh justify-center items-center bg-[#FAFAFA]">
                    <BrandLoader size="lg" message="Loading EazyBuka Portal..." />
                </div>
            }>
                <Router>
                  <AuthPromptProvider>
                    <CartProvider>
                        <WishlistProvider>
                            <RouteTitle />
                            <CallProvider>
                                <Routes>
                                    {/* Auth pages — a signed-in user is sent to the app instead */}
                                    <Route element={<PublicRoute />}>
                                        <Route element={<AuthLayout />}>
                                            <Route path={'/sign-in'} element={<SignIn />} />
                                            <Route path={'/sign-up'} element={<SignUp />} />
                                            <Route path={'/forgot-password'} element={<ForgotPassword />} />
                                        </Route>
                                    </Route>

                                    {/* Visitors land on the dashboard and browse without an account */}
                                    <Route path={'/'} element={<Navigate to="/dashboard" replace />} />

                                    {/* Guest-browsable pages. Actions on them (add to cart, buy,
                                        enrol, book, message) ask for sign-in via useRequireAuth. */}
                                    <Route path={'/dashboard'} element={<DashboardLayout />}>
                                        <Route index element={<HomePage/>} />
                                    </Route>
                                    <Route path={'/marketplace'} element={<DashboardLayout />}>
                                        <Route index element={<MarketplaceHomePage />} />
                                        <Route path={'search'} element={<MarketplaceSearchPage />} />
                                        <Route path={'product/:id'} element={<ProductDetailsPage />} />
                                        <Route path={'store/:providerId'} element={<StoreRedirect />} />
                                    </Route>
                                    <Route path={'/events'} element={<DashboardLayout />}>
                                        <Route index element={<EventPage/>} />
                                        <Route path={':id'} element={<EventDetailsPage/>}/>
                                    </Route>
                                    <Route path={'/courses'} element={<DashboardLayout />}>
                                        <Route index element={<CoursesPage/>} />
                                        <Route path={':id'} element={<CourseDetailsPage/>}/>
                                    </Route>
                                    <Route path={'/providers'} element={<DashboardLayout />}>
                                        <Route index element={<Navigate to="/dashboard" replace />} />
                                        <Route path={':providerId'} element={<ProviderProfilePage />} />
                                    </Route>
                                    <Route path={'/field-experts'} element={<DashboardLayout />}>
                                        <Route index element={<FieldExpertPage/>} />
                                        <Route path={':id'} element={<FieldExpertDetails/>}/>
                                    </Route>

                                    {/* Account-only routes — require an authenticated Firebase user */}
                                    <Route element={<ProtectedRoute />}>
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
                                            <Route path={'checkout/:id'} element={<EventCheckoutPage/>}/>
                                        </Route>

                                        <Route path= {'/payment/callback'} element={<DashboardLayout />}>
                                            <Route index element={<PaymentCallback/>} />
                                        </Route>

                                        <Route path={'/field-experts'} element={<DashboardLayout />}>
                                            <Route path={'book-consultation'} element={<BookConsultationPage/>}/>
                                            <Route path={'message-expert'} element={<MessageExpert/>}/>
                                            <Route path={'match-result/:id'} element={<ConsultationMatchResult/>}/>
                                        </Route>

                                        {/* Bare full-screen route (no DashboardLayout chrome) so the
                                            Stream video call renders edge-to-edge like the provider app. */}
                                        <Route path={'/field-experts/consultation-call'} element={<ConsultationCall/>}/>

                                        <Route path={'/marketplace'} element={<DashboardLayout />}>
                                            <Route path={'checkout'} element={<MarketplaceCheckoutPage />} />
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
                                        {/* The bare /bookings was a blank page (UI-05). */}
                                        <Route index element={<OrderPage/>} />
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

                                    {/* Full-bleed course classroom, exam & certificate routes */}
                                    <Route path={'/courses/:id/learn'} element={<CoursePlayerPage />} />
                                    <Route path={'/courses/:id/exam'} element={<CourseExamPage />} />
                                    <Route path={'/courses/:id/exam/result'} element={<ExamResultPage />} />
                                    <Route path={'/courses/:id/certificate'} element={<CertificateViewPage />} />
                                </Route>

                                {/* Public certificate verification, signed in or out */}
                                <Route path={'/verify-certificate/:id'} element={<CertificateViewPage />} />
                                {/* Linked from every email (BUG-066); open to everyone. */}
                                <Route path={'/privacy'} element={<PrivacyPage />} />
                                <Route path={'/help'} element={<HelpPage />} />
                                <Route path={'/terms'} element={<TermsPage />} />

                                {/* Public "Become a promoter" page, signed in or out (spec 0007 §4.1) */}
                                <Route path={'/promote/join'} element={<PromoterJoinPage />} />

                                {/* 404 Route for unmatched destinations */}
                                <Route path={'*'} element={<NotFoundPage />} />

                            </Routes>
                        </CallProvider>
                        </WishlistProvider>
                    </CartProvider>
                  </AuthPromptProvider>
                </Router>
        </Suspense>
        </>
    )
}

export default App