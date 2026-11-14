import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, getDoc, onSnapshot } from "firebase/firestore";
import { db, functions } from "@/config/firebase";
import { httpsCallable } from "firebase/functions";
import { getAuth } from "firebase/auth";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { Calendar } from "@/components/ui/calendar.tsx";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover.tsx";
import {
    AlertCircle,
    ArrowLeft,
    Calendar as CalendarIcon,
    Check,
    CheckCircle2,
    Clock,
    CreditCard,
    LocateFixed,
    Lock,
    MapPin,
    Phone,
    ShieldCheck,
    Sparkles,
    Star,
    Tag,
    UserCheck,
    Video,
    Wallet,
} from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { toast } from "sonner";
import { z } from "zod";
import { fieldErrors, nigerianPhone } from "@/lib/validation";

const consultationBookingSchema = z
    .object({
        date: z.date({ error: "Please select a session date." }),
        time: z.string().min(1, "Please select a session time."),
        consultationType: z.enum(["physical", "online"]),
        address: z.string().trim().max(200, "Address must be at most 200 characters"),
        contactNumber: nigerianPhone,
        promoCode: z.string().trim().max(30, "Promo codes are at most 30 characters"),
    })
    .superRefine((v, ctx) => {
        if (v.consultationType === "physical" && v.address.length < 5) {
            ctx.addIssue({ code: "custom", path: ["address"], message: "Please enter your address for the physical meetup." });
        }
    });
import { minutesToTimeStr, earliestStartMinutes, validateBookingTime, nowMinutesIfSameDay, timeStrToMinutes } from "@/lib/curfew";
import { formatNaira } from "@/lib/consultation-pricing.ts";
import { getAccuratePosition } from "@/lib/geolocation.ts";
import { reverseGeocode } from "@/lib/utils.ts";

interface AcceptedRequest {
    userId: string;
    status: string;
    expertiseType: string;
    acceptedByName: string;
    acceptedByProfileImage?: string;
    acceptedByRating?: number;
    preferences: {
        reason: string;
        experience: string;
        hours: number;
        sessionType: "online" | "physical";
    };
    ratePerHour: number;
    quotedSubtotal: number;
    quotedVat: number;
    maintenanceFee?: number;
    transportFee?: number;
    quotedAmount: number;
}

const toDateStr = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function BookConsultationPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const requestId = searchParams.get("requestId") ?? "";

    // Form state
    const [calendarOpen, setCalendarOpen] = useState(false);
    const [date, setDate] = useState<Date | undefined>(undefined);
    const [time, setTime] = useState("10:00");
    const [consultationType, setConsultationType] = useState<"physical" | "online">("physical");
    const [address, setAddress] = useState("");
    const [userLocation, setUserLocation] = useState<{
        latitude: number;
        longitude: number;
        address?: string;
    } | null>(null);
    const [locating, setLocating] = useState(false);
    const [contactNumber, setContactNumber] = useState("");
    const [promoCode, setPromoCode] = useState("");

    const [req, setReq] = useState<AcceptedRequest | null>(null);
    const [loadingData, setLoadingData] = useState(true);
    const [loadError, setLoadError] = useState<string | null>(null);

    const [walletBalance, setWalletBalance] = useState<number | null>(null);
    const [paymentMethod, setPaymentMethod] = useState<"wallet" | "paystack">("wallet");
    const [paying, setPaying] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});

    // Both payment buttons run the same checks; the first problem also shows in the banner.
    const validateBooking = (): boolean => {
        const parsed = consultationBookingSchema.safeParse({ date, time, consultationType, address, contactNumber, promoCode });
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            setError(parsed.error.issues[0]?.message || "Please check the booking details.");
            return false;
        }
        // A start time that has passed, for any session type (BUG-041). The curfew check covers it
        // for in-person sessions; an online one in the past would count the expert as late.
        const now = date ? nowMinutesIfSameDay(toDateStr(date)) : null;
        if (now !== null && timeStrToMinutes(time) < now) {
            const message = "That time has already passed. Pick a later time.";
            setErrors({ time: message });
            setError(message);
            return false;
        }
        setErrors({});
        return true;
    };

    // ── Live Wallet balance listener ──────────────────────────────────────────
    useEffect(() => {
        const auth = getAuth();
        const curUser = auth.currentUser;
        if (!curUser?.uid) return;

        const unsub = onSnapshot(doc(db, "wallets", curUser.uid), (snap) => {
            if (snap.exists()) {
                setWalletBalance(Number(snap.data()?.balance) || 0);
            } else {
                setWalletBalance(0);
            }
        });
        return () => unsub();
    }, []);

    // ── Load the accepted request by requestId ──────────────────────────────
    useEffect(() => {
        if (!requestId) {
            setLoadError("This booking link is missing its request. Please start again.");
            setLoadingData(false);
            return;
        }

        // Live listener, not a one-time fetch: while the user fills in this form,
        // the accepted request could expire or be cancelled from another tab —
        // catch that here instead of letting them submit payment against a stale doc.
        const unsub = onSnapshot(
            doc(db, "consultationRequests", requestId),
            (snap) => {
                if (!snap.exists()) {
                    setLoadError("Consultation request not found.");
                    setLoadingData(false);
                    return;
                }
                const data = snap.data() as AcceptedRequest;

                if (data.status !== "accepted") {
                    setLoadError(
                        data.status === "confirmed"
                            ? "This consultation is already booked."
                            : data.status === "cancelled"
                                ? "This consultation request was cancelled."
                                : "No expert has accepted this request yet."
                    );
                    setLoadingData(false);
                    return;
                }

                setLoadError(null);
                setReq(data);
                if (data.preferences?.sessionType) {
                    setConsultationType(data.preferences.sessionType);
                }
                setLoadingData(false);
            },
            (e) => {
                console.error("BookConsultationPage listen error:", e);
                setLoadError("Could not load this consultation. Please try again.");
                setLoadingData(false);
            }
        );

        return () => unsub();
    }, [requestId]);

    // ── Pre-fill address and phone from user profile ────────────────────────
    useEffect(() => {
        const user = getAuth().currentUser;
        if (!user) return;

        (async () => {
            try {
                const userSnap = await getDoc(doc(db, "users", user.uid));
                if (!userSnap.exists()) return;
                const userData = userSnap.data();

                if (userData?.location?.address) {
                    setAddress(userData.location.address);
                    if (userData.location.latitude && userData.location.longitude) {
                        setUserLocation({
                            latitude: userData.location.latitude,
                            longitude: userData.location.longitude,
                            address: userData.location.address,
                        });
                    }
                } else if (userData?.address) {
                    setAddress(userData.address);
                }

                const phone = userData?.phoneNumber || userData?.phone;
                if (phone) {
                    setContactNumber((c) => c || phone);
                }
            } catch (err) {
                console.warn("Failed to load user profile for booking auto-fill:", err);
            }
        })();
    }, []);

    // ── GPS detection ───────────────────────────────────────────────────────
    const handleUseCurrentLocation = async () => {
        setLocating(true);
        try {
            const best = await getAccuratePosition({ desiredAccuracyM: 50, timeoutMs: 12000 });
            let formattedAddress = "";
            try {
                const geo = await reverseGeocode(best.latitude, best.longitude);
                formattedAddress = geo.formattedAddress;
            } catch {
                formattedAddress = `${best.latitude.toFixed(5)}, ${best.longitude.toFixed(5)}`;
            }
            if (formattedAddress) {
                setAddress(formattedAddress);
            }
            setUserLocation({
                latitude: best.latitude,
                longitude: best.longitude,
                address: formattedAddress,
            });
            toast.success("Location updated via GPS");
        } catch (e: any) {
            console.error("Failed to detect location:", e);
            toast.error("Could not retrieve your location. Please type your address manually.");
        } finally {
            setLocating(false);
        }
    };

    // ── Wallet Payment ───────────────────────────────────────────────────────
    const handlePayWithWallet = async () => {
        setError(null);
        if (!req) return;
        if (!validateBooking() || !date) return;

        if (consultationType === "physical") {
            const curfew = validateBookingTime({ dateStr: toDateStr(date), timeStr: time, mode: "start-by" });
            if (!curfew.ok) { setError(curfew.reason); return; }
        }

        const requiredTotal = req.quotedAmount;
        if ((walletBalance || 0) < requiredTotal) {
            toast.error("Insufficient wallet balance. Please top up or pay with Paystack.");
            return;
        }

        setPaying(true);
        try {
            const payFn = httpsCallable<any, any>(functions, "payWithWallet");
            const result = await payFn({
                paymentType: "consultation",
                targetId: requestId,
                metadata: {
                    preferredDate: toDateStr(date),
                    preferredTime: time,
                    sessionType: consultationType,
                    address: address.trim(),
                    userLocation: userLocation || null,
                    contactNumber: contactNumber.trim(),
                },
            });

            if (result.data?.success) {
                toast.success("Consultation booked and confirmed with EazyBuka Wallet!");
                const returnedOrderId = result.data.orderId || result.data.trackOrderId;
                navigate(returnedOrderId ? `/order/consultation/${returnedOrderId}` : "/order");
            } else {
                throw new Error(result.data?.message || "Wallet payment failed");
            }
        } catch (e: any) {
            console.error("Wallet consultation payment error:", e);
            setError(e.message || "Failed to process wallet payment.");
            toast.error(e.message || "Wallet payment failed");
        } finally {
            setPaying(false);
        }
    };

    // ── Paystack Payment ─────────────────────────────────────────────────────
    const handleProceedToPaystack = async () => {
        setError(null);
        if (!req) return;
        if (!validateBooking() || !date) return;

        if (consultationType === "physical") {
            const curfew = validateBookingTime({ dateStr: toDateStr(date), timeStr: time, mode: "start-by" });
            if (!curfew.ok) { setError(curfew.reason); return; }
        }

        const auth = getAuth();
        const curUser = auth.currentUser;
        if (!curUser || !curUser.email) {
            setError("You must be logged in to book a consultation.");
            return;
        }

        try {
            setPaying(true);
            const initFn = httpsCallable<any, {
                success: boolean;
                authorization_url: string;
                reference: string;
            }>(functions, "initializeConsultationPayment");

            const result = await initFn({
                requestId,
                email: curUser.email,
                origin: window.location.origin,
                metadata: {
                    preferredDate: toDateStr(date),
                    preferredTime: time,
                    sessionType: consultationType,
                    address: address.trim(),
                    userLocation: userLocation || null,
                    contactNumber: contactNumber.trim(),
                    userName: curUser.displayName || "",
                },
            });

            if (result.data.success) {
                window.location.href = result.data.authorization_url;
            } else {
                throw new Error("Failed to initialize payment gateway");
            }
        } catch (e: any) {
            console.error("Paystack payment initialization error:", e);
            setError(e.message || "Failed to initialize payment. Please try again.");
            toast.error(e.message || "Payment initialization failed");
        } finally {
            setPaying(false);
        }
    };

    if (loadingData) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[60vh]">
                <BrandLoader size="md" message="Loading consultation booking summary..." />
            </div>
        );
    }

    if (loadError || !req) {
        return (
            <div className="max-w-md mx-auto px-5 py-20 text-center">
                <div className="w-16 h-16 rounded-full bg-amber-50 flex items-center justify-center text-amber-500 mx-auto mb-4 shadow-2xs">
                    <AlertCircle className="w-8 h-8" />
                </div>
                <h2 className="text-xl sm:text-2xl font-black text-slate-950 mb-2 tracking-tight">
                    Consultation Unavailable
                </h2>
                <p className="text-sm text-slate-500 mb-8 leading-relaxed">
                    {loadError ?? "This consultation request is invalid or has already been booked."}
                </p>
                <Button
                    className="bg-amber-400 hover:bg-amber-500 text-slate-950 font-bold px-6 py-3 rounded-xl shadow-xs"
                    onClick={() => navigate("/field-experts")}
                >
                    Browse Field Experts
                </Button>
            </div>
        );
    }

    const hours = req.preferences.hours;
    const ratePerHour = req.ratePerHour;
    const sessionType = consultationType; // Use the toggled state, not the initial preference
    const subtotal = req.quotedSubtotal;
    const vat = req.quotedVat;
    const maintenanceFee = req.maintenanceFee ?? 0;

    // Dynamically calculate transport fee based on current session type toggle
    const transportFee = sessionType === "physical" ? 5000 : 0;

    // Recalculate total based on current session type (physical includes transport, online doesn't)
    const totalAmount = subtotal + vat + maintenanceFee + transportFee;

    return (
        <div className="w-full max-w-7xl mx-auto px-3.5 sm:px-6 lg:px-8 pb-28 lg:pb-16 pt-2">
            {/* Top Navigation & Breadcrumb Trail */}
            <div className="flex items-center justify-between py-3 mb-4">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => navigate(-1)}
                        className="inline-flex items-center justify-center w-9 h-9 rounded-xl bg-white border border-slate-200 text-slate-700 hover:bg-amber-50 hover:text-amber-800 hover:border-amber-300 transition-all shadow-2xs cursor-pointer group"
                        title="Go back"
                    >
                        <ArrowLeft className="w-4 h-4 group-hover:-translate-x-0.5 transition-transform" />
                    </button>

                    <Breadcrumb>
                        <BreadcrumbList>
                            <BreadcrumbItem>
                                <BreadcrumbLink href="/field-experts" className="text-xs sm:text-sm font-medium text-slate-500 hover:text-slate-900">
                                    Field Experts
                                </BreadcrumbLink>
                            </BreadcrumbItem>
                            <BreadcrumbSeparator />
                            <BreadcrumbItem>
                                <BreadcrumbPage className="text-xs sm:text-sm font-bold text-slate-900">
                                    Book Consultation
                                </BreadcrumbPage>
                            </BreadcrumbItem>
                        </BreadcrumbList>
                    </Breadcrumb>
                </div>

                <div className="flex items-center gap-2">
                    <Badge variant="outline" className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-bold px-2.5 py-1">
                        <Lock className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                        256-Bit SSL Escrow
                    </Badge>
                </div>
            </div>

            {/* Error Banner */}
            {error && (
                <div className="mb-6 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 flex items-center justify-between text-xs font-semibold">
                    <span>⚠️ {error}</span>
                    <button onClick={() => setError(null)} className="text-rose-500 hover:text-rose-700">✕</button>
                </div>
            )}

            {/* Main Content Layout: 2-Column Responsive Grid */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8 items-start">
                {/* Left Column: Expert, Consultation Offering, Logistics & Payment Methods */}
                <div className="lg:col-span-2 space-y-6 text-start">
                    {/* Matched Expert Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
                                <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                    Matched Field Expert
                                </h3>
                                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-xs font-bold gap-1">
                                    <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                    Confirmed Specialist
                                </Badge>
                            </div>

                            <div className="flex items-center gap-4">
                                {req.acceptedByProfileImage ? (
                                    <img
                                        src={req.acceptedByProfileImage}
                                        alt={req.acceptedByName}
                                        className="w-14 h-14 rounded-2xl object-cover ring-2 ring-amber-200 shadow-2xs shrink-0"
                                    />
                                ) : (
                                    <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black text-lg flex items-center justify-center ring-2 ring-amber-200 shadow-2xs shrink-0">
                                        {(req.acceptedByName || "E").charAt(0).toUpperCase()}
                                    </div>
                                )}

                                <div className="flex-1 min-w-0">
                                    <h4 className="font-black text-slate-950 text-base sm:text-lg leading-tight truncate">
                                        {req.acceptedByName}
                                    </h4>
                                    <p className="text-xs text-slate-500 mt-0.5">
                                        Accredited {req.expertiseType} Expert
                                    </p>
                                    <div className="flex items-center gap-3 mt-1.5 flex-wrap">
                                        <span className="inline-flex items-center gap-1 text-xs font-bold text-slate-800 bg-amber-50 border border-amber-200/80 rounded-md px-2 py-0.5">
                                            <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                                            {req.acceptedByRating ? req.acceptedByRating.toFixed(1) : "New"}
                                        </span>
                                        <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                                            Acceptance Verified
                                        </span>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Consultation Offering Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-3">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                                <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                    Consultation Offering
                                </h3>
                                <Badge className="bg-amber-100 text-amber-900 border-amber-300 font-bold text-xs">
                                    {consultationType === "online" ? "Remote Video Session" : "In-Person Meetup"}
                                </Badge>
                            </div>

                            <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-100 space-y-2">
                                <div className="flex items-center justify-between">
                                    <h4 className="font-bold text-sm sm:text-base text-slate-900">
                                        {req.expertiseType} Advisory
                                    </h4>
                                    <span className="font-black text-sm sm:text-base text-slate-950">
                                        {formatNaira(subtotal)}
                                    </span>
                                </div>
                                <p className="text-xs text-slate-500 leading-relaxed">
                                    {req.preferences?.reason || "1-on-1 personalized advisory session."}
                                </p>
                                <div className="flex flex-wrap gap-2 pt-1 text-xs text-slate-600">
                                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-medium">
                                        ⏱️ {hours} {hours === 1 ? "hour" : "hours"}
                                    </span>
                                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-medium">
                                        💰 {formatNaira(ratePerHour)} / hr
                                    </span>
                                    <span className="px-2 py-0.5 rounded-md bg-white border border-slate-200 font-medium capitalize">
                                        🎯 Level: {req.preferences?.experience || "Standard"}
                                    </span>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Booking Schedule & Logistics Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-4">
                            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                                <h3 className="font-extrabold text-base sm:text-lg text-slate-900">
                                    Schedule & Logistics
                                </h3>
                                <Badge variant="secondary" className="text-xs font-semibold">
                                    Step 2 of 2
                                </Badge>
                            </div>

                            {/* Date & Time Picker */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                        Session Date *
                                    </Label>
                                    <Popover open={calendarOpen} onOpenChange={setCalendarOpen}>
                                        <PopoverTrigger asChild>
                                            <Button
                                                variant="outline"
                                                className="w-full h-11 justify-between rounded-xl border-slate-200 text-sm font-medium"
                                            >
                                                <span>{date ? toDateStr(date) : "Select consultation date"}</span>
                                                <CalendarIcon className="w-4 h-4 text-slate-400" />
                                            </Button>
                                        </PopoverTrigger>
                                        <PopoverContent className="w-auto p-0 rounded-2xl shadow-xl border-slate-200" align="start">
                                            <Calendar
                                                mode="single"
                                                selected={date}
                                                onSelect={(selected) => {
                                                    setDate(selected);
                                                    setCalendarOpen(false);
                                                }}
                                                disabled={(d) => d < new Date(new Date().setHours(0, 0, 0, 0))}
                                            />
                                        </PopoverContent>
                                    </Popover>
                                </div>

                                <div className="space-y-1.5">
                                    <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                        Start Time *
                                    </Label>
                                    <Input
                                        type="time"
                                        value={time}
                                        onChange={(e) => setTime(e.target.value)}
                                        className="h-11 rounded-xl border-slate-200 text-sm"
                                    />
                                    {errors.time && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.time}</p>}
                                    {consultationType === "physical" && (
                                        <p className="text-[11px] text-amber-700 font-semibold flex items-center gap-1 mt-1">
                                            <Clock className="w-3 h-3" />
                                            Physical sessions must start by 10:00 PM for safety curfew.
                                        </p>
                                    )}
                                </div>
                            </div>

                            {/* Meeting Format Selector */}
                            <div className="space-y-1.5 pt-2">
                                <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                    Meeting Format
                                </Label>
                                <div className="grid grid-cols-2 gap-3">
                                    <button
                                        type="button"
                                        onClick={() => setConsultationType("physical")}
                                        className={`p-3 rounded-xl border text-start transition-all flex items-center gap-2.5 ${
                                            consultationType === "physical"
                                                ? "border-amber-400 bg-amber-50/70 font-bold text-slate-900 shadow-2xs"
                                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                                        }`}
                                    >
                                        <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
                                        <span className="text-xs">Physical In-Person</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => setConsultationType("online")}
                                        className={`p-3 rounded-xl border text-start transition-all flex items-center gap-2.5 ${
                                            consultationType === "online"
                                                ? "border-amber-400 bg-amber-50/70 font-bold text-slate-900 shadow-2xs"
                                                : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                                        }`}
                                    >
                                        <Video className="w-4 h-4 text-blue-600 shrink-0" />
                                        <span className="text-xs">Online Call & Chat</span>
                                    </button>
                                </div>
                            </div>

                            {/* Address input if Physical */}
                            {consultationType === "physical" && (
                                <div className="space-y-2 pt-2">
                                    <div className="flex items-center justify-between">
                                        <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                                            Meetup Location Address *
                                        </Label>
                                        <Button
                                            type="button"
                                            variant="ghost"
                                            size="sm"
                                            onClick={handleUseCurrentLocation}
                                            disabled={locating}
                                            className="h-7 px-2 text-xs text-amber-700 hover:text-amber-800 hover:bg-amber-50 font-semibold"
                                        >
                                            <LocateFixed className="w-3.5 h-3.5 mr-1" />
                                            {locating ? "Detecting..." : "Use Current GPS"}
                                        </Button>
                                    </div>
                                    <div className="relative">
                                        <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                                        <Input
                                            placeholder="Enter your exact street address or apartment..."
                                            value={address}
                                            onChange={(e) => setAddress(e.target.value)}
                                            className="h-11 pl-10 rounded-xl border-slate-200 text-sm"
                                        />
                                    </div>
                                    {errors.address && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.address}</p>}
                                </div>
                            )}

                            {/* Contact Phone */}
                            <div className="space-y-1.5 pt-1">
                                <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block">
                                    Contact Phone Number *
                                </Label>
                                <div className="relative">
                                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3.5" />
                                    <Input
                                        placeholder="e.g. 08012345678"
                                        value={contactNumber}
                                        onChange={(e) => setContactNumber(e.target.value)}
                                        className="h-11 pl-10 rounded-xl border-slate-200 text-sm"
                                    />
                                </div>
                                {errors.contactNumber && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.contactNumber}</p>}
                            </div>
                        </CardContent>
                    </Card>

                    {/* Payment Method Selector */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <h3 className="font-extrabold text-base sm:text-lg text-slate-900 mb-1">
                                Choose Payment Method
                            </h3>
                            <p className="text-xs text-slate-500 mb-4">
                                Funds are held safely in escrow and only released after your session is completed.
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                                {/* EazyBuka Wallet Option */}
                                <div
                                    onClick={() => setPaymentMethod("wallet")}
                                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                        paymentMethod === "wallet"
                                            ? "border-amber-400 bg-amber-50/60 shadow-xs"
                                            : "border-slate-200 hover:border-slate-300 bg-white"
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-700 flex items-center justify-center">
                                                <Wallet className="w-4 h-4" />
                                            </div>
                                            <span className="font-extrabold text-sm text-slate-900">EazyBuka Wallet</span>
                                        </div>
                                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                            paymentMethod === "wallet" ? "border-amber-500 bg-amber-500 text-white" : "border-slate-300"
                                        }`}>
                                            {paymentMethod === "wallet" && <Check className="w-3 h-3" />}
                                        </div>
                                    </div>
                                    <div className="text-xs text-slate-500 flex items-center justify-between pt-1">
                                        <span>Available Balance:</span>
                                        <span className="font-black text-slate-900">
                                            {walletBalance === null ? "..." : `₦${walletBalance.toLocaleString("en-NG")}`}
                                        </span>
                                    </div>
                                    {walletBalance !== null && walletBalance < totalAmount && (
                                        <p className="text-[11px] text-rose-600 font-semibold mt-2 flex items-center gap-1">
                                            <AlertCircle className="w-3 h-3 shrink-0" />
                                            Insufficient balance (need ₦{(totalAmount - (walletBalance || 0)).toLocaleString()} more)
                                        </p>
                                    )}
                                </div>

                                {/* Paystack Gateway Option */}
                                <div
                                    onClick={() => setPaymentMethod("paystack")}
                                    className={`p-4 rounded-xl border-2 cursor-pointer transition-all ${
                                        paymentMethod === "paystack"
                                            ? "border-amber-400 bg-amber-50/60 shadow-xs"
                                            : "border-slate-200 hover:border-slate-300 bg-white"
                                    }`}
                                >
                                    <div className="flex items-center justify-between mb-2">
                                        <div className="flex items-center gap-2.5">
                                            <div className="w-8 h-8 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center">
                                                <CreditCard className="w-4 h-4" />
                                            </div>
                                            <span className="font-extrabold text-sm text-slate-900">Cards / Transfer</span>
                                        </div>
                                        <div className={`w-5 h-5 rounded-full border flex items-center justify-center ${
                                            paymentMethod === "paystack" ? "border-amber-500 bg-amber-500 text-white" : "border-slate-300"
                                        }`}>
                                            {paymentMethod === "paystack" && <Check className="w-3 h-3" />}
                                        </div>
                                    </div>
                                    <p className="text-xs text-slate-500 pt-1">Pay via Paystack gateway (Card, Bank, USSD)</p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Promo Code Card */}
                    <Card className="rounded-2xl border-slate-200/90 shadow-2xs bg-white overflow-hidden">
                        <CardContent className="p-4 sm:p-6">
                            <Label className="text-xs font-bold text-slate-700 mb-2 block">Promo Code</Label>
                            <div className="flex gap-2">
                                <div className="relative flex-1">
                                    <Tag className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                                    <Input
                                        className="pl-10 h-10 rounded-xl border-slate-200 text-sm font-medium uppercase focus-visible:ring-amber-400"
                                        placeholder="Enter promo code"
                                        value={promoCode}
                                        onChange={(e) => setPromoCode(e.target.value)}
                                    />
                                </div>
                                {errors.promoCode && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.promoCode}</p>}
                                <Button variant="outline" className="h-10 px-4 rounded-xl border-slate-200 font-bold text-xs">
                                    Apply
                                </Button>
                            </div>
                        </CardContent>
                    </Card>
                </div>

                {/* Right Column: Sticky Payment Summary Sidebar */}
                <div className="lg:col-span-1">
                    <div className="sticky top-24 space-y-4 text-start">
                        <Card className="rounded-2xl border-slate-200 shadow-md bg-white overflow-hidden">
                            <CardContent className="p-5 sm:p-6 space-y-4">
                                <h3 className="font-extrabold text-lg text-slate-900 pb-3 border-b border-slate-100">
                                    Payment Summary
                                </h3>

                                <div className="space-y-3 text-xs sm:text-sm">
                                    <div className="flex justify-between text-slate-600">
                                        <span>Consultation Rate ({hours} hr × ₦{ratePerHour.toLocaleString("en-NG")}/hr)</span>
                                        <span className="font-bold text-slate-900">
                                            {formatNaira(subtotal)}
                                        </span>
                                    </div>

                                    <div className="flex justify-between text-slate-600">
                                        <span>VAT (7.5%)</span>
                                        <span className="font-bold text-slate-900">
                                            {formatNaira(vat)}
                                        </span>
                                    </div>

                                    <div className="flex justify-between text-slate-600">
                                        <div>
                                            <span>Service Fee (2.5%)</span>
                                            <span className="block text-[10px] text-slate-400 mt-0.5">
                                                Company maintenance
                                            </span>
                                        </div>
                                        <span className="font-bold text-slate-900">
                                            {formatNaira(maintenanceFee)}
                                        </span>
                                    </div>

                                    {sessionType === "physical" && transportFee > 0 && (
                                        <div className="flex justify-between text-slate-600">
                                            <div>
                                                <span>Transportation Fee</span>
                                                <span className="block text-[10px] text-slate-400 mt-0.5">
                                                    Physical consultation
                                                </span>
                                            </div>
                                            <span className="font-bold text-slate-900">
                                                {formatNaira(transportFee)}
                                            </span>
                                        </div>
                                    )}

                                    {sessionType === "online" && (
                                        <div className="flex justify-between items-center text-emerald-600 bg-emerald-50 p-2 rounded-lg">
                                            <span className="text-xs font-semibold">✓ No transport fee (online session)</span>
                                        </div>
                                    )}

                                    <div className="pt-3 border-t border-slate-200 flex justify-between items-baseline">
                                        <span className="font-black text-slate-950 text-base">Total Amount</span>
                                        <span className="font-black text-xl text-slate-950">
                                            {formatNaira(totalAmount)}
                                        </span>
                                    </div>
                                </div>

                                {/* Security callout */}
                                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200/80 text-xs text-amber-950 space-y-1">
                                    <div className="flex items-center gap-1.5 font-bold">
                                        <ShieldCheck className="w-4 h-4 text-amber-700" />
                                        <span>Protected by Escrow</span>
                                    </div>
                                    <p className="text-[11px] text-amber-900/90 leading-tight">
                                        Your payment is secured until the session ends and you approve completion.
                                    </p>
                                </div>

                                {/* Checkout CTA */}
                                <Button
                                    onClick={paymentMethod === "wallet" ? handlePayWithWallet : handleProceedToPaystack}
                                    disabled={paying || (paymentMethod === "wallet" && walletBalance !== null && walletBalance < totalAmount)}
                                    className="w-full h-12 rounded-xl bg-amber-400 hover:bg-amber-500 text-slate-950 font-black text-sm shadow-md transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                >
                                    {paying ? (
                                        "Processing Booking..."
                                    ) : paymentMethod === "wallet" ? (
                                        <>
                                            <Wallet className="w-4 h-4" />
                                            <span>Pay {formatNaira(totalAmount)} with Wallet</span>
                                        </>
                                    ) : (
                                        <>
                                            <CreditCard className="w-4 h-4" />
                                            <span>Proceed to Paystack Payment →</span>
                                        </>
                                    )}
                                </Button>

                                <p className="text-[11px] text-slate-400 text-center leading-tight">
                                    By completing payment, you accept EazyBuka's Consultation Policies and Escrow Terms.
                                </p>
                            </CardContent>
                        </Card>
                    </div>
                </div>
            </div>
        </div>
    );
}
