import { useEffect, useState } from "react";
import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import { Calendar } from "@/components/ui/calendar";
import { Button } from "@/components/ui/button.tsx";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Label } from "@/components/ui/label.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
    Popover,
    PopoverContent,
    PopoverTrigger,
} from "@/components/ui/popover";
import { ChevronDownIcon } from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { db } from "@/config/firebase";
import { getFunctions, httpsCallable } from "firebase/functions";
import { getAuth } from "firebase/auth";
import { minutesToTimeStr, earliestStartMinutes, validateBookingTime } from "@/lib/curfew";


interface Consultation {
    id: string;
    title: string;
    bio: string;
    price: number;
    category: string;
    imageUrl: string;
    rating: number;
}

interface FieldExpert {
    userId: string;
    userName: string;
    phoneNumber: string;
    consultations: Consultation[];
}


const formatPrice = (price: number) => `₦${price.toLocaleString("en-NG")}`;

// Local calendar date as "YYYY-MM-DD" (the curfew helpers compare wall-clock dates).
const toDateStr = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;


function BookConsultationPage() {
    const [searchParams] = useSearchParams();

    const providerId = searchParams.get("providerId") ?? "";
    const consultationId = searchParams.get("consultationId") ?? "";

    // Form state
    const [open, setOpen] = useState(false);
    const [date, setDate] = useState<Date | undefined>(undefined);
    const [time, setTime] = useState("10:00");
    const [consultationType, setConsultationType] = useState<"physical" | "online">("physical");
    const [address, setAddress] = useState("");
    const [contactNumber, setContactNumber] = useState("");

    const [_ , setExpert] = useState<FieldExpert | null>(null);
    const [consultation, setConsultation] = useState<Consultation | null>(null);
    const [loadingData, setLoadingData] = useState(true);

    const [paying, setPaying] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // ── Fetch expert + consultation ──────────────────────────────────────────
    useEffect(() => {
        if (!providerId || !consultationId) return;

        (async () => {
            try {
                const snap = await getDoc(doc(db, "field-experts", providerId));
                if (!snap.exists()) return;

                const data = snap.data() as FieldExpert;
                setExpert(data);

                const found = (data.consultations ?? []).find((c) => c.id === consultationId);
                setConsultation(found ?? null);

                if (data.phoneNumber) setContactNumber(data.phoneNumber);
            } catch (e) {
                console.error("BookConsultationPage fetch error:", e);
            } finally {
                setLoadingData(false);
            }
        })();
    }, [providerId, consultationId]);

    useEffect(() => {
        const user = getAuth().currentUser;
        if (!user) return;

        (async () => {
            const userSnap = await getDoc(doc(db, "users", user.uid));
            if (!userSnap.exists()) return;
            const userData = userSnap.data();
            if (userData?.address) setAddress(userData.address);
            if (userData?.phoneNumber && !contactNumber) setContactNumber(userData.phoneNumber);
        })();
    }, []);


    const handleProceedToPayment = async () => {
        setError(null);

        if (!date) { setError("Please select a date."); return; }
        if (!time) { setError("Please select a time."); return; }
        if (!contactNumber) { setError("Please enter a contact number."); return; }
        if (!consultation) return;

        // Curfew: physical consultations must start by 10:00 PM (online is unrestricted).
        // Mirrored authoritatively in the initializeConsultationPayment function.
        if (consultationType === "physical") {
            const curfew = validateBookingTime({ dateStr: toDateStr(date), timeStr: time, mode: "start-by" });
            if (!curfew.ok) { setError(curfew.reason); return; }
        }

        const auth = getAuth();
        const user = auth.currentUser;
        if (!user || !user.email) {
            setError("You must be logged in to book a consultation.");
            return;
        }

        try {
            setPaying(true);

            const functions = getFunctions();
            const initFn = httpsCallable<any, {
                success: boolean;
                authorization_url: string;
                reference: string;
            }>(functions, "initializeConsultationPayment");

            const result = await initFn({
                providerId,
                consultationId,
                amount: consultation.price,
                email: user.email,
                origin: window.location.origin, // so the function redirects back to the right site (local vs Vercel)
                metadata: {
                    preferredDate: date.toISOString(),
                    preferredTime: time,
                    consultationType,
                    address,
                    contactNumber,
                    userName: user.displayName || "",
                },
            });

            if (result.data.success) {


                window.location.href = result.data.authorization_url;
            }
        } catch (e: any) {
            setError(e.message || "Failed to initialize payment. Please try again.");
        } finally {
            setPaying(false);
        }
    };

    if (loadingData) {
        return (
            <div className="flex items-center justify-center h-48 text-muted-foreground">
                Loading...
            </div>
        );
    }

    if (!consultation) {
        return (
            <div className="flex items-center justify-center h-48 text-muted-foreground">
                Consultation not found.
            </div>
        );
    }

    return (
        <div>
            <Header
                leftSide={
                    <Input
                        placeholder="Search.."
                        rightIcon={<FaX size={10} />}
                        leftIcon={<FaSearch size={15} />}
                    />
                }
                EnableProfile
            />

            <div className="py-3 flex items-center justify-between">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/field-experts">Field Experts</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Book Consultation</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <div>
                {/* Consultation summary */}
                <div className="flex flex-col gap-2 items-start pt-4">
                    <h1 className="text-xl font-bold">{consultation.title}</h1>
                    <p className="text-sm text-black/70">{consultation.bio}</p>
                    <p className="text-sm text-black">
                        Price: {formatPrice(consultation.price)}
                    </p>
                </div>

                {/* Form */}
                <div className="md:max-w-[35%] py-8 flex flex-col gap-3">

                    {/* Date + Time */}
                    <div className="flex gap-4 justify-between">
                        <div className="flex flex-col gap-3 flex-1">
                            <Label htmlFor="date-picker" className="px-1">
                                Select Date
                            </Label>
                            <Popover open={open} onOpenChange={setOpen}>
                                <PopoverTrigger asChild>
                                    <Button
                                        variant="outline"
                                        id="date-picker"
                                        className="w-full justify-between font-normal"
                                    >
                                        {date ? date.toLocaleDateString() : "Select date"}
                                        <ChevronDownIcon />
                                    </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto overflow-hidden p-0" align="start">
                                    <Calendar
                                        mode="single"
                                        selected={date}
                                        captionLayout="dropdown"
                                        onSelect={(d) => {
                                            setDate(d);
                                            setOpen(false);
                                        }}
                                        disabled={(d) => d < new Date()}
                                    />
                                </PopoverContent>
                            </Popover>
                        </div>

                        <div className="flex flex-col gap-3 flex-1">
                            <Label htmlFor="time-picker" className="px-1">
                                Select Time
                            </Label>
                            <Input
                                type="time"
                                id="time-picker"
                                value={time}
                                onChange={(e) => setTime(e.target.value)}
                                max={consultationType === "physical" ? "22:00" : undefined}
                                min={
                                    consultationType === "physical" && date
                                        ? minutesToTimeStr(earliestStartMinutes(toDateStr(date)))
                                        : undefined
                                }
                                className="bg-background appearance-none [&::-webkit-calendar-picker-indicator]:hidden w-full"
                            />
                            {consultationType === "physical" && (
                                <p className="text-xs text-black/60 px-1">
                                    Physical consultations run 6:00 AM to 10:00 PM.
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Consultation type */}
                    <div className="py-4">
                        <Label className="mb-4">Select Type</Label>
                        <RadioGroup
                            value={consultationType}
                            onValueChange={(v) => setConsultationType(v as "physical" | "online")}
                            className="flex gap-4 mt-2"
                        >
                            <div className="flex items-center space-x-2">
                                <RadioGroupItem value="physical" id="physical" />
                                <Label htmlFor="physical">Physical</Label>
                            </div>
                            <div className="flex items-center space-x-2">
                                <RadioGroupItem value="online" id="online" />
                                <Label htmlFor="online">Online</Label>
                            </div>
                        </RadioGroup>
                    </div>

                    {/* Address */}
                    <div>
                        <div className="flex justify-between items-center">
                            <Label>
                                {consultationType === "physical" ? "Your Address" : "Online Meeting Link / Notes"}
                            </Label>
                            <Button
                                variant="ghost"
                                className="text-[#FFDB58]"
                                onClick={() => setAddress("")}
                            >
                                Clear
                            </Button>
                        </div>
                        <Input
                            value={address}
                            onChange={(e) => setAddress(e.target.value)}
                            className="bg-background w-full"
                            placeholder={
                                consultationType === "physical"
                                    ? "Enter your address"
                                    : "Enter meeting link or notes"
                            }
                        />
                    </div>

                    {/* Contact */}
                    <div>
                        <Label className="pb-2">Contact Number</Label>
                        <Input
                            value={contactNumber}
                            onChange={(e) => setContactNumber(e.target.value)}
                            className="bg-background w-full"
                            placeholder="Enter contact phone number"
                        />
                    </div>

                    {/* Error */}
                    {error && (
                        <p className="text-red-500 text-sm">{error}</p>
                    )}

                    {/* CTA */}
                    <Button
                        className="text-white bg-[#FFDB58] my-10"
                        onClick={handleProceedToPayment}
                        disabled={paying}
                    >
                        {paying ? "Processing..." : `Pay ${formatPrice(consultation.price)}`}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export default BookConsultationPage;