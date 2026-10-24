import { useEffect, useRef, useState } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { BrowserMultiFormatReader } from "@zxing/library";
import { toast } from "sonner";
import { z } from "zod";

const ticketCodeSchema = z.string().trim().min(4, "Enter the ticket code").max(40, "Ticket codes are at most 40 characters").regex(/^[A-Za-z0-9-]+$/, "Ticket codes only use letters, numbers and dashes");
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import {
    CheckCircle2,
    AlertTriangle,
    XCircle,
    Search,
    Camera,
    CameraOff,
    Users,
    ArrowLeft,
} from "lucide-react";
import { checkInAttendee, getEventById, getEventAttendees } from "@/services/eventService";
import type { EventDocument } from "@easybuka/shared";

interface ScanResultState {
    type: "VALID" | "ALREADY_CHECKED_IN" | "INVALID_TICKET" | "WRONG_EVENT" | "CANCELLED";
    message: string;
    ticket?: any;
}

function CheckInGuestPage() {
    const { id } = useParams<{ id: string }>();
    const navigate = useNavigate();

    const [event, setEvent] = useState<EventDocument | null>(null);
    const [isScanning, setIsScanning] = useState(false);
    const [scanResult, setScanResult] = useState<ScanResultState | null>(null);
    const [checkedInCount, setCheckedInCount] = useState(0);
    const [totalGuests, setTotalGuests] = useState(0);
    const [manualSearch, setManualSearch] = useState("");
    const [isManualChecking, setIsManualChecking] = useState(false);

    const videoRef = useRef<HTMLVideoElement>(null);
    const readerRef = useRef<BrowserMultiFormatReader | null>(null);
    const isProcessingScan = useRef(false);

    // Audio chime generator using browser AudioContext
    const playChime = (type: "success" | "warning" | "error") => {
        try {
            const ctx = new (window.AudioContext || (window as any).webkitAudioContext)();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);

            if (type === "success") {
                osc.frequency.setValueAtTime(587.33, ctx.currentTime); // D5
                osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1); // A5
                gain.gain.setValueAtTime(0.3, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
                osc.start();
                osc.stop(ctx.currentTime + 0.35);
            } else if (type === "warning") {
                osc.type = "sawtooth";
                osc.frequency.setValueAtTime(350, ctx.currentTime);
                osc.frequency.setValueAtTime(300, ctx.currentTime + 0.15);
                gain.gain.setValueAtTime(0.3, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
                osc.start();
                osc.stop(ctx.currentTime + 0.4);
            } else {
                osc.type = "sawtooth";
                osc.frequency.setValueAtTime(220, ctx.currentTime);
                gain.gain.setValueAtTime(0.4, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.4);
                osc.start();
                osc.stop(ctx.currentTime + 0.4);
            }
        } catch (_) {}
    };

    useEffect(() => {
        if (!id) return;
        const loadEvent = async () => {
            try {
                const [eventData, attendees] = await Promise.all([
                    getEventById(id),
                    getEventAttendees(id),
                ]);
                setEvent(eventData);
                setTotalGuests(attendees.length);
                setCheckedInCount(attendees.filter((a) => a.checkedIn).length);
            } catch (err) {
                console.error("Failed to load event for check-in:", err);
            }
        };
        loadEvent();

        readerRef.current = new BrowserMultiFormatReader();

        return () => {
            stopScanning();
        };
    }, [id]);

    const startScanning = async () => {
        if (!id) {
            toast.error("Event ID is missing");
            return;
        }

        try {
            setIsScanning(true);
            setScanResult(null);

            if (readerRef.current && videoRef.current) {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: "environment" },
                });
                videoRef.current.srcObject = stream;

                await readerRef.current.decodeFromVideoDevice(
                    null,
                    videoRef.current,
                    async (result, _error) => {
                        if (result && !isProcessingScan.current) {
                            const code = result.getText();
                            if (code && code.trim()) {
                                isProcessingScan.current = true;
                                await handleProcessScannedCode(code.trim());
                                // Debounce next scan by 2 seconds
                                setTimeout(() => {
                                    isProcessingScan.current = false;
                                }, 2000);
                            }
                        }
                    }
                );
            }
        } catch (err) {
            console.error("Scanner error:", err);
            setIsScanning(false);
            toast.error("Could not access camera. Please check camera permissions.");
        }
    };

    const stopScanning = () => {
        if (readerRef.current) {
            readerRef.current.reset();
        }
        if (videoRef.current && videoRef.current.srcObject) {
            const stream = videoRef.current.srcObject as MediaStream;
            stream.getTracks().forEach((track) => track.stop());
            videoRef.current.srcObject = null;
        }
        setIsScanning(false);
    };

    const handleProcessScannedCode = async (code: string) => {
        if (!id) return;
        try {
            const res = await checkInAttendee(id, code);
            setScanResult({
                type: res.resultCode,
                message: res.message,
                ticket: res.ticket,
            });

            if (res.resultCode === "VALID") {
                playChime("success");
                setCheckedInCount((prev) => prev + 1);
                toast.success(res.message);
            } else if (res.resultCode === "ALREADY_CHECKED_IN") {
                playChime("warning");
                toast.warning(res.message);
            } else {
                playChime("error");
                toast.error(res.message);
            }
        } catch (error: any) {
            console.error("Check-in error:", error);
            playChime("error");
            setScanResult({
                type: "INVALID_TICKET",
                message: error.message || "Failed to validate ticket",
            });
            toast.error(error.message || "Validation failed");
        }
    };

    const handleManualCheckIn = async (e: React.FormEvent) => {
        e.preventDefault();
        const parsedCode = ticketCodeSchema.safeParse(manualSearch);
        if (!parsedCode.success) {
            if (manualSearch.trim()) toast.error(parsedCode.error.issues[0].message);
            return;
        }
        setIsManualChecking(true);
        await handleProcessScannedCode(parsedCode.data);
        setManualSearch("");
        setIsManualChecking(false);
    };

    const percentCheckedIn = totalGuests > 0 ? Math.round((checkedInCount / totalGuests) * 100) : 0;

    return (
        <div className="w-full pb-16">
            <div className="py-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        {id && (
                            <>
                                <BreadcrumbItem>
                                    <BreadcrumbLink href={`/events/event-details/${id}`}>
                                        {event?.title || "Event Details"}
                                    </BreadcrumbLink>
                                </BreadcrumbItem>
                                <BreadcrumbSeparator />
                            </>
                        )}
                        <BreadcrumbItem>
                            <BreadcrumbPage>Gate Check-In</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header
                Title={`Gate Scanner: ${event?.title || "Live Check-In"}`}
                Buttons={
                    <Button
                        variant="outline"
                        size="sm"
                        className="flex items-center gap-1 text-xs"
                        onClick={() => navigate(`/events/event-details/${id || ""}`)}
                    >
                        <ArrowLeft size={14} /> Back to Event
                    </Button>
                }
            />

            <div className="py-4 grid grid-cols-1 lg:grid-cols-3 gap-6 text-start">
                {/* Left: Camera Scanner Feed */}
                <div className="lg:col-span-2 space-y-4">
                    <Card className="border-gray-200 shadow-sm overflow-hidden">
                        <CardContent className="p-4 sm:p-6 space-y-4">
                            <div className="flex items-center justify-between">
                                <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                                    <Camera size={18} className="text-[#CCAB46]" /> Live QR Gate Scanner
                                </h3>
                                <span className="text-xs px-2.5 py-0.5 rounded-full bg-yellow-100 text-yellow-800 font-medium">
                                    {isScanning ? "Camera Active" : "Ready"}
                                </span>
                            </div>

                            <div className="relative w-full aspect-[4/3] bg-gray-950 rounded-xl overflow-hidden flex items-center justify-center border-2 border-gray-800 shadow-inner">
                                <video
                                    ref={videoRef}
                                    className="w-full h-full object-cover"
                                    autoPlay
                                    playsInline
                                    muted
                                />

                                {isScanning ? (
                                    <div className="absolute inset-0 pointer-events-none flex flex-col items-center justify-center">
                                        {/* Target viewfinder box */}
                                        <div className="w-56 h-56 border-2 border-[#E6C34F] rounded-2xl relative shadow-lg">
                                            <div className="absolute -top-1 -left-1 w-6 h-6 border-t-4 border-l-4 border-[#E6C34F] rounded-tl-lg" />
                                            <div className="absolute -top-1 -right-1 w-6 h-6 border-t-4 border-r-4 border-[#E6C34F] rounded-tr-lg" />
                                            <div className="absolute -bottom-1 -left-1 w-6 h-6 border-b-4 border-l-4 border-[#E6C34F] rounded-bl-lg" />
                                            <div className="absolute -bottom-1 -right-1 w-6 h-6 border-b-4 border-r-4 border-[#E6C34F] rounded-br-lg" />
                                            {/* Laser scan line animation */}
                                            <div className="w-full h-0.5 bg-red-500 shadow-[0_0_8px_red] animate-pulse absolute top-1/2 -translate-y-1/2" />
                                        </div>
                                        <p className="text-white text-xs mt-4 bg-black/60 backdrop-blur-sm px-3 py-1 rounded-full">
                                            Align attendee QR code inside frame
                                        </p>
                                    </div>
                                ) : (
                                    <div className="text-center p-6 space-y-3">
                                        <div className="w-14 h-14 rounded-full bg-gray-900 border border-gray-800 flex items-center justify-center mx-auto text-gray-500">
                                            <CameraOff size={28} />
                                        </div>
                                        <p className="text-gray-400 text-sm font-medium">Camera is idle</p>
                                        <Button
                                            onClick={startScanning}
                                            className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-bold px-6 shadow-md"
                                        >
                                            Start Camera Scanner
                                        </Button>
                                    </div>
                                )}
                            </div>

                            {isScanning && (
                                <div className="flex justify-center pt-1">
                                    <Button
                                        variant="outline"
                                        onClick={stopScanning}
                                        className="text-red-600 border-red-200 hover:bg-red-50 text-xs flex items-center gap-1.5"
                                    >
                                        <CameraOff size={14} /> Stop Camera
                                    </Button>
                                </div>
                            )}
                        </CardContent>
                    </Card>

                    {/* Scan Result Feedback Card */}
                    {scanResult && (
                        <div
                            className={`p-4 rounded-xl border transition-all duration-300 ${
                                scanResult.type === "VALID"
                                    ? "bg-green-50 border-green-300 text-green-900"
                                    : scanResult.type === "ALREADY_CHECKED_IN"
                                    ? "bg-amber-50 border-amber-300 text-amber-900"
                                    : "bg-red-50 border-red-300 text-red-900"
                            }`}
                        >
                            <div className="flex items-start gap-3">
                                {scanResult.type === "VALID" && (
                                    <CheckCircle2 size={24} className="text-green-600 flex-shrink-0 mt-0.5" />
                                )}
                                {scanResult.type === "ALREADY_CHECKED_IN" && (
                                    <AlertTriangle size={24} className="text-amber-600 flex-shrink-0 mt-0.5" />
                                )}
                                {(scanResult.type === "INVALID_TICKET" ||
                                    scanResult.type === "WRONG_EVENT" ||
                                    scanResult.type === "CANCELLED") && (
                                    <XCircle size={24} className="text-red-600 flex-shrink-0 mt-0.5" />
                                )}

                                <div className="space-y-1 flex-1">
                                    <h4 className="font-bold text-base">{scanResult.message}</h4>
                                    {scanResult.ticket && (
                                        <div className="text-xs space-y-0.5 opacity-90">
                                            <p>
                                                <span className="font-semibold">Guest:</span>{" "}
                                                {scanResult.ticket.attendeeName || "Guest"}
                                            </p>
                                            {scanResult.ticket.tierName && (
                                                <p>
                                                    <span className="font-semibold">Tier:</span>{" "}
                                                    {scanResult.ticket.tierName}
                                                </p>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <Button
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => setScanResult(null)}
                                    className="text-xs h-7 px-2"
                                >
                                    Dismiss
                                </Button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Right: Guest Attendance Counter & Manual Search */}
                <div className="space-y-6">
                    {/* Live Counter Card */}
                    <Card className="border-gray-200 shadow-sm text-center">
                        <CardContent className="p-6 space-y-4">
                            <div className="flex items-center justify-center gap-2 text-gray-500 text-xs font-semibold uppercase tracking-wider">
                                <Users size={15} /> Attendance Progress
                            </div>

                            <div>
                                <div className="text-5xl font-black text-[#CCAB46]">
                                    {checkedInCount}
                                </div>
                                <p className="text-xs text-gray-500 mt-1">
                                    out of {totalGuests} registered guests
                                </p>
                            </div>

                            <div className="w-full bg-gray-100 h-2.5 rounded-full overflow-hidden">
                                <div
                                    className="bg-green-500 h-full rounded-full transition-all duration-500"
                                    style={{ width: `${percentCheckedIn}%` }}
                                />
                            </div>

                            <p className="text-xs font-medium text-gray-700">
                                {percentCheckedIn}% Checked In
                            </p>
                        </CardContent>
                    </Card>

                    {/* Manual Ticket Entry Form */}
                    <Card className="border-gray-200 shadow-sm">
                        <CardContent className="p-5 space-y-3">
                            <h4 className="font-bold text-gray-900 text-sm">Manual Guest Check-In</h4>
                            <p className="text-xs text-gray-500">
                                If an attendee’s screen is broken or battery is low, search by their Ticket Code or Name.
                            </p>

                            <form onSubmit={handleManualCheckIn} className="space-y-2.5 pt-1">
                                <Input
                                    placeholder="Enter Ticket Code (e.g. FREE-LAG-XYZ)"
                                    value={manualSearch}
                                    onChange={(e) => setManualSearch(e.target.value)}
                                    className="text-xs"
                                />
                                <Button
                                    type="submit"
                                    className="w-full bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-semibold text-xs py-4 flex items-center justify-center gap-1.5"
                                    disabled={isManualChecking || !manualSearch.trim()}
                                >
                                    <Search size={14} /> Validate & Check In
                                </Button>
                            </form>
                        </CardContent>
                    </Card>
                </div>
            </div>
        </div>
    );
}

export default CheckInGuestPage;