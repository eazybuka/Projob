import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { doc, getDoc, setDoc, deleteDoc, updateDoc, serverTimestamp, onSnapshot } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { toast } from "sonner";
import {
    CallingState,
    ParticipantView,
    StreamCall,
    StreamTheme,
    StreamVideo,
    StreamVideoClient,
    useCall,
    useCallStateHooks,
    useParticipantViewContext,
    type Call,
    type StreamVideoParticipant,
    type VideoPlaceholderProps,
} from "@stream-io/video-react-sdk";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import "./consultation-call.css";
import {
    AlertTriangle,
    ArrowLeft,
    CheckCircle2,
    Clock,
    Mic,
    MicOff,
    Video,
    VideoOff,
    Monitor,
    MonitorOff,
    PhoneOff,
    SwitchCamera,
    Maximize,
    Minimize,
    Info,
    LayoutGrid,
    Maximize2,
    BellRing,
    Wifi,
    WifiOff,
    RotateCw,
    ShieldAlert,
    ShieldCheck,
    Calendar,
    User as UserIcon,
    Copy,
    Check,
} from "lucide-react";
import { auth, db, functions } from "@/config/firebase";
import { Button } from "@/components/ui/button";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { CALL_JOIN_EARLY_GRACE_MIN, CALL_TYPE, callIdFor, consultationCallWindow, watInstant } from "@easybuka/shared";
import { ringtoneManager } from "@/lib/audio-ringtone";

type TokenResponse = { apiKey: string; token: string; userId: string; callStartedAt: number };

type OrderDoc = {
    requestId?: string;
    hours?: number;
    userId?: string;
    userName?: string;
    expertId?: string;
    providerId?: string;
    expertName?: string;
    providerName?: string;
    preferredDate?: string;
    preferredTime?: string;
};

type CallMeta = {
    totalSeconds: number;
    expertName: string;
    expertUid: string;
    callStartedAt: number;
    preferredDate?: string;
    preferredTime?: string;
    hours?: number;
};

/** hh:mm:ss (or mm:ss if under an hour). */
function fmtCountdown(totalSeconds: number): string {
    const s = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = (n: number) => n.toString().padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/** Google Meet / Zoom style camera-off placeholder with soundwave ripples when speaking */
function BrandVideoPlaceholder({ style }: VideoPlaceholderProps) {
    const { participant } = useParticipantViewContext();
    const isSelf = participant.isLocalParticipant;
    const isSpeaking = participant.isSpeaking;
    const label = (participant.name || participant.userId || "?").trim();
    const initials = label
        .split(/\s+/)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();

    return (
        <div
            style={style}
            className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-b from-[#1b1e27] to-[#111319] select-none p-4"
        >
            <div className="relative flex items-center justify-center my-auto">
                {/* Speaking Ripple Rings */}
                {isSpeaking && (
                    <>
                        <span className="absolute w-36 h-36 rounded-full bg-[#FFDB58]/20 animate-speaker-ripple" />
                        <span className="absolute w-28 h-28 rounded-full bg-emerald-500/20 animate-ping duration-1000" />
                    </>
                )}

                <div
                    className={`relative w-24 h-24 sm:w-28 sm:h-28 rounded-full flex items-center justify-center font-bold text-3xl sm:text-4xl shadow-2xl transition-transform duration-300 ${
                        isSpeaking ? "scale-105 ring-4 ring-emerald-400/80" : ""
                    } ${
                        isSelf
                            ? "bg-gradient-to-tr from-teal-600 to-teal-400 text-white"
                            : "bg-gradient-to-tr from-[#FFDB58] to-[#E5A800] text-neutral-900"
                    }`}
                >
                    {initials}
                </div>
            </div>

            <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-black/40 backdrop-blur-md border border-white/10 text-xs text-white/90 font-medium mb-4">
                <span>{isSelf ? "You (Camera off)" : `${label} (Camera off)`}</span>
            </div>
        </div>
    );
}

/** Participant Tile Overlay Badge: bottom-left name, mic wave visualizer, active border */
function TileOverlay({ participant }: { participant: StreamVideoParticipant }) {
    const isSelf = participant.isLocalParticipant;
    const isSpeaking = participant.isSpeaking;
    const isAudioMuted = !participant.audioStream && !participant.isSpeaking;
    const name = isSelf ? "You" : participant.name || "Expert";

    return (
        <>
            {/* Active Speaker Border Glow */}
            <div
                className={`absolute inset-0 rounded-2xl pointer-events-none transition-all duration-300 ${
                    isSpeaking
                        ? "ring-3 ring-emerald-400 shadow-[0_0_25px_rgba(52,211,153,0.35)]"
                        : "ring-1 ring-white/10"
                }`}
            />

            {/* Top Right: Connection status */}
            <div className="absolute top-3 right-3 z-10 flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md border border-white/10 text-[11px] text-white/80">
                <Wifi className="w-3 h-3 text-emerald-400" />
                <span className="hidden sm:inline font-mono">HD</span>
            </div>

            {/* Bottom Left: Name + Audio Visualizer */}
            <div className="absolute bottom-3 left-3 z-10 flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/70 backdrop-blur-md border border-white/10 text-xs text-white shadow-lg">
                {isSpeaking ? (
                    /* Animated 3-Bar Equalizer */
                    <div className="flex items-center gap-0.5 h-3.5 px-0.5">
                        <span className="w-0.5 bg-emerald-400 rounded-full eq-bar-1" />
                        <span className="w-0.5 bg-emerald-400 rounded-full eq-bar-2" />
                        <span className="w-0.5 bg-emerald-400 rounded-full eq-bar-3" />
                    </div>
                ) : isAudioMuted ? (
                    <MicOff className="w-3.5 h-3.5 text-red-400" />
                ) : (
                    <Mic className="w-3.5 h-3.5 text-white/80" />
                )}

                <span className="font-medium tracking-tight truncate max-w-[140px] sm:max-w-[200px]">
                    {name}
                </span>
            </div>
        </>
    );
}

type CallError = {
    title: string;
    message: string;
    isNetworkIssue?: boolean;
    canRetry?: boolean;
};

function ConsultationCallPage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const orderId = searchParams.get("orderId");
    const mode = searchParams.get("mode") === "audio" ? "audio" : "video";

    const [client, setClient] = useState<StreamVideoClient | null>(null);
    const [call, setCall] = useState<Call | null>(null);
    const [meta, setMeta] = useState<CallMeta | null>(null);
    const [error, setError] = useState<CallError | null>(null);
    const [retryCount, setRetryCount] = useState(0);
    const [isRetrying, setIsRetrying] = useState(false);

    const handleRetry = useCallback(() => {
        setError(null);
        setIsRetrying(true);
        setRetryCount((prev) => prev + 1);
    }, []);

    useEffect(() => {
        setIsRetrying(false);
        if (!orderId) {
            setError({
                title: "Missing Booking Information",
                message: "Please open this call from an existing consultation booking.",
                canRetry: false,
            });
            return;
        }

        let cancelled = false;
        let teardown: (() => void) | null = null;
        let handleUnload: (() => void) | null = null;

        (async () => {
            try {
                const snap = await getDoc(doc(db, "orders", orderId));
                if (!snap.exists()) throw new Error("not-found");
                const order = snap.data() as OrderDoc;

                const requestId: string | undefined = order.requestId;
                if (!requestId) throw new Error("not-found");

                const hours = Number(order.hours) > 0 ? Number(order.hours) : 1;
                const expertName: string = order.expertName || order.providerName || "Field Expert";
                const expertUid: string = order.expertId || order.providerId || "";

                // Booked-date gating
                const callWindow = consultationCallWindow(order.preferredDate, order.preferredTime, hours);
                if (callWindow) {
                    const now = Date.now();
                    if (now < callWindow.startMs) {
                        const start = watInstant(order.preferredDate || "", order.preferredTime || "");
                        throw new Error(
                            `This consultation is booked for ${
                                start
                                    ? start.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })
                                    : order.preferredDate
                            }. You can join up to ${CALL_JOIN_EARLY_GRACE_MIN} minutes early.`
                        );
                    }
                    if (now > callWindow.endMs) {
                        throw new Error("This consultation's booked time has passed.");
                    }
                }

                // Mint Stream token for customer
                const getToken = httpsCallable<{ orderId: string }, TokenResponse>(
                    functions,
                    "getStreamVideoToken"
                );
                const { data } = await getToken({ orderId });
                if (cancelled) return;

                const displayName =
                    auth.currentUser?.displayName || order.userName || "Client";

                const localClient = new StreamVideoClient({
                    apiKey: data.apiKey,
                    user: { id: data.userId, name: displayName },
                    token: data.token,
                });
                const localCall = localClient.call(CALL_TYPE, callIdFor(requestId));

                teardown = () => {
                    ringtoneManager.stopAll();
                    // Clean up activeCalls signalling doc
                    deleteDoc(doc(db, "activeCalls", orderId)).catch(() => {});
                    localCall.leave().catch(() => {});
                    localClient.disconnectUser().catch(() => {});
                };
                // Catch the tab-close/hard-navigation case the React effect
                // cleanup below can't reach on its own, so the activeCalls doc
                // doesn't get orphaned in "ringing"/"connected" forever.
                handleUnload = () => teardown?.();
                window.addEventListener("pagehide", handleUnload);

                await localCall.join({ create: true });
                if (mode === "audio") await localCall.camera.disable().catch(() => {});
                if (cancelled) {
                    teardown();
                    return;
                }

                // Immediately sync live consultation start event to backend
                const syncEventOnJoin = httpsCallable(functions, "syncConsultationCallEvent");
                syncEventOnJoin({ orderId, event: "joined" }).catch(() => {});

                setClient(localClient);
                setCall(localCall);
                setMeta({
                    totalSeconds: hours * 3600,
                    expertName,
                    expertUid,
                    callStartedAt: data.callStartedAt,
                    preferredDate: order.preferredDate,
                    preferredTime: order.preferredTime,
                    hours,
                });

                // Signalling in Firestore: register consultation call in activeCalls
                // This triggers real-time ringing modal in the expert's app!
                if (expertUid) {
                    const callDocRef = doc(db, "activeCalls", orderId);
                    setDoc(
                        callDocRef,
                        {
                            orderId,
                            callType: "consultation",
                            callerId: auth.currentUser?.uid || data.userId,
                            callerName: displayName,
                            callerPhoto: auth.currentUser?.photoURL || "",
                            callerRole: "customer",
                            receiverId: expertUid,
                            receiverName: expertName,
                            mode,
                            status: "ringing",
                            createdAt: serverTimestamp(),
                            updatedAt: serverTimestamp(),
                        },
                        { merge: true }
                    ).catch((err) => console.warn("Failed to set activeCalls doc:", err));
                }

                // Best-effort push notification ring via Cloud Function
                const notifyPeer = httpsCallable(functions, "notifyConsultationCallPeer");
                notifyPeer({ orderId, mode }).catch((e) =>
                    console.warn("notifyConsultationCallPeer failed:", e)
                );
            } catch (e) {
                console.error("❌ consultation call setup failed:", e);
                if (cancelled) return;
                const msg = e instanceof Error ? e.message : String(e ?? "");

                const isNetworkOrCert =
                    msg.includes("SFU WS connection") ||
                    msg.includes("1006") ||
                    msg.includes("Failed to fetch") ||
                    msg.includes("CERT") ||
                    msg.includes("authority") ||
                    msg.includes("net::ERR") ||
                    msg.includes("network") ||
                    msg.includes("WebSocket") ||
                    msg.includes("location hint");

                if (isNetworkOrCert) {
                    setError({
                        title: "Connection Blocked or Unavailable",
                        message:
                            "Unable to establish a secure real-time connection to the video servers. This typically happens on restricted networks (such as corporate, office, or school Wi-Fi), active VPNs, or firewalls blocking WebSockets.",
                        isNetworkIssue: true,
                        canRetry: true,
                    });
                } else if (msg === "not-found") {
                    setError({
                        title: "Consultation Not Found",
                        message: "This consultation could not be found or has expired.",
                        canRetry: false,
                    });
                } else if (
                    msg.startsWith("This consultation is booked for") ||
                    msg === "This consultation's booked time has passed."
                ) {
                    setError({
                        title: "Outside Scheduled Window",
                        message: msg,
                        canRetry: true,
                    });
                } else if (msg.includes("not a participant")) {
                    setError({
                        title: "Access Denied",
                        message: "You don't have permission to join this consultation.",
                        canRetry: false,
                    });
                } else if (msg.includes("Not a consultation order")) {
                    setError({
                        title: "Invalid Order",
                        message: "This booking is not a consultation order.",
                        canRetry: false,
                    });
                } else if (msg.includes("STREAM_API_KEY") || msg.includes("STREAM_API_SECRET")) {
                    setError({
                        title: "Configuration Error",
                        message: "Video calling is not properly configured. Please contact support.",
                        canRetry: false,
                    });
                } else if (msg.includes("Could not generate video call credentials")) {
                    setError({
                        title: "Temporary Connection Issue",
                        message: "Unable to generate video credentials at this moment. Please try again in a few moments.",
                        canRetry: true,
                    });
                } else {
                    setError({
                        title: "Unable to Join Call",
                        message: msg || "A temporary issue occurred while joining the consultation room. Please try again.",
                        isNetworkIssue: false,
                        canRetry: true,
                    });
                }
            }
        })();

        return () => {
            cancelled = true;
            if (handleUnload) window.removeEventListener("pagehide", handleUnload);
            teardown?.();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderId, retryCount]);

    if (error) {
        return (
            <div className="px-safe fixed inset-0 z-50 flex items-center justify-center bg-[#0d0e12] text-white p-4 sm:p-6 overflow-y-auto">
                <div className="max-w-md w-full bg-[#161821] border border-white/10 rounded-2xl p-6 sm:p-8 flex flex-col items-center text-center shadow-2xl animate-in fade-in zoom-in-95 duration-200">
                    <div
                        className={`w-16 h-16 rounded-2xl flex items-center justify-center mb-4 ${
                            error.isNetworkIssue
                                ? "bg-amber-500/10 border border-amber-500/20 text-amber-400"
                                : "bg-red-500/10 border border-red-500/20 text-red-400"
                        }`}
                    >
                        {error.isNetworkIssue ? (
                            <WifiOff className="w-8 h-8" />
                        ) : (
                            <PhoneOff className="w-8 h-8" />
                        )}
                    </div>

                    <h2 className="text-xl font-bold tracking-tight text-white mb-2">
                        {error.title}
                    </h2>
                    <p className="text-sm text-neutral-300 leading-relaxed mb-6">
                        {error.message}
                    </p>

                    {error.isNetworkIssue && (
                        <div className="w-full text-left bg-white/[0.03] border border-white/[0.08] rounded-xl p-4 mb-6">
                            <p className="text-xs font-semibold text-amber-400 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
                                <ShieldAlert className="w-3.5 h-3.5" />
                                Recommended Troubleshooting
                            </p>
                            <ul className="text-xs text-neutral-400 space-y-2 list-disc list-inside">
                                <li>
                                    <span className="text-neutral-200 font-medium">Switch Wi-Fi / Hotspot:</span> Connect to a personal mobile hotspot or standard home Wi-Fi instead of a restricted corporate/office network.
                                </li>
                                <li>
                                    <span className="text-neutral-200 font-medium">Disable VPN / Proxy:</span> Temporarily pause VPNs (e.g. FortiClient, corporate VPNs) or antivirus web filtering.
                                </li>
                                <li>
                                    <span className="text-neutral-200 font-medium">Browser permissions:</span> Ensure your browser has granted microphone and camera permissions.
                                </li>
                            </ul>
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row items-center gap-3 w-full">
                        {error.canRetry && (
                            <Button
                                onClick={handleRetry}
                                disabled={isRetrying}
                                className="w-full sm:flex-1 bg-[#FFDB58] text-gray-900 font-semibold hover:bg-[#F59E0B] transition-colors flex items-center justify-center gap-2 h-11"
                            >
                                <RotateCw className={`w-4 h-4 ${isRetrying ? "animate-spin" : ""}`} />
                                {isRetrying ? "Retrying..." : "Try Again"}
                            </Button>
                        )}
                        <Button
                            variant="outline"
                            onClick={() => navigate(-1)}
                            className="w-full sm:flex-1 border-white/20 bg-white/5 text-white hover:bg-white/10 hover:text-white transition-colors h-11"
                        >
                            <ArrowLeft className="w-4 h-4 mr-1.5" />
                            Go Back
                        </Button>
                    </div>
                </div>
            </div>
        );
    }

    if (!client || !call || !meta) {
        return (
            <div className="px-safe fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-[#0d0e12] text-white">
                <BrandLoader size="md" message="Setting up secure video room…" />
            </div>
        );
    }

    return (
        <div className="easybuka-stage">
            <StreamVideo client={client}>
                <StreamCall call={call}>
                    <StreamTheme className="h-full w-full">
                        <MeetCallStage
                            orderId={orderId!}
                            meta={meta}
                            initialMode={mode}
                        />
                    </StreamTheme>
                </StreamCall>
            </StreamVideo>
        </div>
    );
}

/** Helper to extract join time */
function joinedAtMs(p: StreamVideoParticipant): number {
    const j = p.joinedAt as unknown as { seconds?: number | bigint; nanos?: number } | undefined;
    if (!j) return 0;
    return Number(j.seconds ?? 0) * 1000 + Math.floor(Number(j.nanos ?? 0) / 1e6);
}

/** Google Meet / Zoom World-Class Stage */
function MeetCallStage({
    orderId,
    meta,
    initialMode,
}: {
    orderId: string;
    meta: CallMeta;
    initialMode: "audio" | "video";
}) {
    const navigate = useNavigate();
    const call = useCall();
    const {
        useParticipants,
        useLocalParticipant,
        useCallCallingState,
        useCameraState,
        useMicrophoneState,
        useScreenShareState,
    } = useCallStateHooks();

    const participants = useParticipants();
    const localParticipant = useLocalParticipant();
    const callingState = useCallCallingState();

    const { isMute: isCameraMuted } = useCameraState();
    const { isMute: isMicMuted } = useMicrophoneState();
    const { isMute: isScreenShareMuted } = useScreenShareState();
    const isLocalSpeaking = !!localParticipant?.isSpeaking;

    const [viewMode, setViewMode] = useState<"speaker" | "grid">("speaker");
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [isInfoOpen, setIsInfoOpen] = useState(false);
    const [ringCooldown, setRingCooldown] = useState(0);
    const [copied, setCopied] = useState(false);

    // Collapsed participants (filter duplicate/ghost sessions)
    const visibleParticipants = useMemo(() => {
        const locals: StreamVideoParticipant[] = [];
        const remoteByUser = new Map<string, StreamVideoParticipant>();
        for (const p of participants) {
            if (p.isLocalParticipant) {
                locals.push(p);
                continue;
            }
            const cur = remoteByUser.get(p.userId);
            if (!cur || joinedAtMs(p) > joinedAtMs(cur)) remoteByUser.set(p.userId, p);
        }
        return [...locals, ...remoteByUser.values()];
    }, [participants]);

    const remoteParticipants = useMemo(() => {
        return visibleParticipants.filter((p) => !p.isLocalParticipant);
    }, [visibleParticipants]);

    const isPeerConnected = remoteParticipants.length > 0;

    const [sessionData, setSessionData] = useState<any>(null);
    const [waitElapsedSeconds, setWaitElapsedSeconds] = useState(0);
    const [resolvingNoShow, setResolvingNoShow] = useState(false);
    const [respondingExtension, setRespondingExtension] = useState(false);
    const [confirmLeaveOpen, setConfirmLeaveOpen] = useState(false);

    // Subscribe to forensic audit document in consultationSessions/{orderId}
    useEffect(() => {
        if (!orderId) return;
        const unsub = onSnapshot(doc(db, "consultationSessions", orderId), (snap) => {
            if (snap.exists()) {
                setSessionData(snap.data());
            }
        });
        return () => unsub();
    }, [orderId]);

    // Track wait timer when peer is not connected
    useEffect(() => {
        if (isPeerConnected) {
            setWaitElapsedSeconds(0);
            return;
        }
        const interval = setInterval(() => {
            setWaitElapsedSeconds((prev) => prev + 1);
        }, 1000);
        return () => clearInterval(interval);
    }, [isPeerConnected]);

    // When peer connects: mark connected and start periodic heartbeat to sync overlap seconds
    useEffect(() => {
        if (isPeerConnected) {
            updateDoc(doc(db, "activeCalls", orderId), { status: "connected" }).catch(() => {});
            const syncEvent = httpsCallable(functions, "syncConsultationCallEvent");
            syncEvent({ orderId, event: "connected" }).catch(() => {});

            // Heartbeat every 30s to compute cumulative overlap seconds on backend
            const hb = setInterval(() => {
                syncEvent({ orderId, event: "heartbeat", elapsedSeconds: 30 }).catch(() => {});
            }, 30000);
            return () => clearInterval(hb);
        }
    }, [isPeerConnected, orderId]);

    // Timer countdown
    const startedAtMs = meta.callStartedAt;
    const computeRemaining = useCallback(
        () => Math.max(0, meta.totalSeconds - (Date.now() - startedAtMs) / 1000),
        [meta.totalSeconds, startedAtMs]
    );

    const [remaining, setRemaining] = useState(computeRemaining());
    const redirected = useRef(false);

    useEffect(() => {
        if (callingState === CallingState.LEFT && !redirected.current) {
            redirected.current = true;
            ringtoneManager.stopAll();
            deleteDoc(doc(db, "activeCalls", orderId)).catch(() => {});
            const syncEvent = httpsCallable(functions, "syncConsultationCallEvent");
            syncEvent({ orderId, event: "leave" }).catch(() => {});
            navigate(`/order/consultation/${orderId}`, { replace: true });
        }
    }, [callingState, navigate, orderId]);

    // Claim 100% Refund on Provider No-Show (>10 minutes waiting)
    const handleClaimNoShow = async () => {
        if (!orderId || resolvingNoShow) return;
        setResolvingNoShow(true);
        try {
            const resolveNoShow = httpsCallable(functions, "resolveConsultationNoShow");
            const res: any = await resolveNoShow({ orderId });
            if (res.data?.success) {
                toast.success("100% refund credited to your wallet for expert no-show!");
                ringtoneManager.stopAll();
                deleteDoc(doc(db, "activeCalls", orderId)).catch(() => {});
                call?.leave().catch(() => {});
                navigate(`/order/consultation/${orderId}`, { replace: true });
            }
        } catch (err: any) {
            toast.error(err?.message || "Could not resolve no-show. Please try again.");
        } finally {
            setResolvingNoShow(false);
        }
    };

    // Client response to provider late join (Hybrid policy)
    const handleRespondExtension = async (accept: boolean) => {
        if (!orderId || respondingExtension) return;
        setRespondingExtension(true);
        try {
            const respondFn = httpsCallable(functions, "respondToProviderLateExtension");
            await respondFn({ orderId, acceptExtension: accept });
            if (accept) {
                toast.success("Extension accepted! Additional time added to your session.");
            } else {
                toast.info("Original end time kept. Unused time will be refunded upon completion.");
            }
        } catch (err: any) {
            toast.error(err?.message || "Could not respond to extension.");
        } finally {
            setRespondingExtension(false);
        }
    };

    useEffect(() => {
        if (callingState !== CallingState.JOINED) return;
        setRemaining(computeRemaining());
        const id = window.setInterval(() => setRemaining(computeRemaining()), 1000);
        return () => window.clearInterval(id);
    }, [callingState, computeRemaining]);

    // Time warning notifications
    const warned5Min = useRef(false);
    const warned1Min = useRef(false);
    useEffect(() => {
        if (remaining <= 300 && remaining > 290 && !warned5Min.current) {
            warned5Min.current = true;
            toast.warning("5 minutes remaining in this consultation.");
        }
        if (remaining <= 60 && remaining > 50 && !warned1Min.current) {
            warned1Min.current = true;
            toast.error("1 minute remaining before the call ends.");
        }
        if (callingState === CallingState.JOINED && remaining <= 0) {
            toast("Your booked time is up.");
            call?.leave().catch(() => {});
        }
    }, [remaining, callingState, call]);

    // Cooldown timer for "Ring Again" button
    useEffect(() => {
        if (ringCooldown <= 0) return;
        const timer = setInterval(() => setRingCooldown((c) => Math.max(0, c - 1)), 1000);
        return () => clearInterval(timer);
    }, [ringCooldown]);

    // Ring Again handler
    const handleRingAgain = async () => {
        if (ringCooldown > 0) return;
        setRingCooldown(25);
        toast.info(`Calling ${meta.expertName} again…`);
        try {
            updateDoc(doc(db, "activeCalls", orderId), {
                updatedAt: serverTimestamp(),
                status: "ringing",
            }).catch(() => {});

            const notifyPeer = httpsCallable(functions, "notifyConsultationCallPeer");
            await notifyPeer({ orderId, mode: initialMode });
            toast.success(`Ring notification sent to ${meta.expertName}`);
        } catch {
            toast.error("Could not send ringing notification");
        }
    };

    // Fullscreen toggle
    const toggleFullscreen = () => {
        if (!document.fullscreenElement) {
            document.documentElement.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
        } else {
            document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
        }
    };

    // Copy order ID
    const handleCopyId = () => {
        navigator.clipboard.writeText(orderId);
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
    };

    const isWarnTime = remaining <= 300;
    const isDangerTime = remaining <= 60;

    return (
        <div className="relative flex flex-col h-[100dvh] w-full bg-[#0d0e12] overflow-hidden">
            {/* ── TOP BAR (Google Meet Style) ── */}
            <header className="relative z-20 flex items-center justify-between px-4 py-3 bg-neutral-900/80 backdrop-blur-xl border-b border-white/10 text-white">
                {/* Left: Exit button & Info */}
                <div className="flex items-center gap-3">
                    <button
                        type="button"
                        onClick={() => call?.leave().catch(() => {})}
                        aria-label="Leave call"
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/90 transition-colors cursor-pointer"
                    >
                        <ArrowLeft className="w-5 h-5" />
                    </button>

                    <div className="min-w-0">
                        <div className="flex items-center gap-2">
                            <h1 className="text-sm sm:text-base font-semibold truncate max-w-[150px] sm:max-w-[260px]">
                                {meta.expertName}
                            </h1>
                            <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
                                <ShieldCheck className="w-3 h-3" />
                                <span>Encrypted</span>
                            </span>
                        </div>
                        <p className="text-xs text-neutral-400 flex items-center gap-1.5">
                            <span
                                className={`w-2 h-2 rounded-full ${
                                    isPeerConnected ? "bg-emerald-400 animate-pulse" : "bg-amber-400 animate-ping"
                                }`}
                            />
                            <span>{isPeerConnected ? "Connected" : `Waiting for ${meta.expertName}…`}</span>
                        </p>
                    </div>
                </div>

                {/* Center: Countdown Timer Badge */}
                <div className="flex items-center">
                    <div
                        className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-semibold tabular-nums shadow-lg transition-colors ${
                            isDangerTime
                                ? "bg-red-600 text-white animate-pulse"
                                : isWarnTime
                                ? "bg-amber-500 text-neutral-900"
                                : "bg-[#FFDB58] text-neutral-900"
                        }`}
                        title="Booked consultation time remaining"
                    >
                        <Clock className="w-3.5 h-3.5" />
                        <span>{fmtCountdown(remaining)} remaining</span>
                    </div>
                </div>

                {/* Right: Layout Switcher & Action buttons */}
                <div className="flex items-center gap-1.5">
                    {/* View Switcher (Speaker vs Grid) */}
                    {isPeerConnected && (
                        <button
                            type="button"
                            onClick={() => setViewMode((m) => (m === "speaker" ? "grid" : "speaker"))}
                            title={viewMode === "speaker" ? "Switch to Grid View" : "Switch to Speaker View"}
                            className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/90 transition-colors cursor-pointer"
                        >
                            {viewMode === "speaker" ? (
                                <LayoutGrid className="w-4 h-4" />
                            ) : (
                                <Maximize2 className="w-4 h-4" />
                            )}
                        </button>
                    )}

                    {/* Info Toggle */}
                    <button
                        type="button"
                        onClick={() => setIsInfoOpen((o) => !o)}
                        title="Consultation Details"
                        className={`p-2 rounded-xl transition-colors cursor-pointer ${
                            isInfoOpen ? "bg-[#FFDB58] text-neutral-900" : "bg-white/5 hover:bg-white/10 text-white/90"
                        }`}
                    >
                        <Info className="w-4 h-4" />
                    </button>

                    {/* Fullscreen Toggle */}
                    <button
                        type="button"
                        onClick={toggleFullscreen}
                        title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
                        className="hidden sm:flex p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/90 transition-colors cursor-pointer"
                    >
                        {isFullscreen ? <Minimize className="w-4 h-4" /> : <Maximize className="w-4 h-4" />}
                    </button>
                </div>
            </header>

            {/* ── REAL-TIME ATTENDANCE & NO-SHOW / LATE EXTENSION BANNERS ── */}
            {!isPeerConnected && !sessionData?.providerJoinedAt && waitElapsedSeconds >= 600 && (
                <div className="relative z-20 flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-2.5 bg-gradient-to-r from-rose-950/95 via-red-900/90 to-rose-950/95 border-b border-rose-500/40 text-rose-100 text-xs sm:text-sm animate-in fade-in duration-300">
                    <div className="flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                        <span>
                            Your expert has not joined after <strong>10 minutes</strong> ({Math.floor(waitElapsedSeconds / 60)}m elapsed). You are entitled to an immediate 100% refund.
                        </span>
                    </div>
                    <Button
                        size="sm"
                        onClick={handleClaimNoShow}
                        disabled={resolvingNoShow}
                        className="bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs h-8 px-3 rounded-lg shadow-sm shrink-0 cursor-pointer"
                    >
                        {resolvingNoShow ? "Processing Refund..." : "Claim 100% Refund & Exit"}
                    </Button>
                </div>
            )}

            {!isPeerConnected && sessionData?.providerJoinedAt && (
                <div className="relative z-20 flex items-center justify-between px-4 py-2 bg-gradient-to-r from-amber-950/90 via-slate-900 to-amber-950/90 border-b border-amber-500/30 text-amber-200 text-xs animate-in fade-in duration-300">
                    <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                        <span>
                            Your expert temporarily disconnected. The session is still active and waiting for them to rejoin.
                        </span>
                    </div>
                    <span className="text-[11px] text-amber-300/80">Reconnection in progress</span>
                </div>
            )}

            {isPeerConnected && sessionData?.providerJoinedLate && sessionData?.extensionAccepted === undefined && (
                <div className="relative z-20 flex flex-col sm:flex-row items-center justify-between gap-3 px-4 py-2.5 bg-gradient-to-r from-amber-950/95 via-amber-900/90 to-yellow-950/95 border-b border-amber-500/40 text-amber-100 text-xs sm:text-sm animate-in fade-in duration-300">
                    <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-amber-400 shrink-0" />
                        <span>
                            Your expert joined <strong>{sessionData.providerLateMinutes || 15} minutes late</strong>. Accept a session extension for your full duration, or keep the scheduled end time to receive an automatic 25% refund.
                        </span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <Button
                            size="sm"
                            onClick={() => handleRespondExtension(true)}
                            disabled={respondingExtension}
                            className="bg-amber-400 hover:bg-amber-500 text-neutral-900 font-bold text-xs h-8 px-3 rounded-lg shadow-sm cursor-pointer"
                        >
                            Accept Extension (+{sessionData.providerLateMinutes || 15}m)
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleRespondExtension(false)}
                            disabled={respondingExtension}
                            className="border-amber-400/40 bg-black/40 hover:bg-black/60 text-amber-200 text-xs h-8 px-3 rounded-lg cursor-pointer"
                        >
                            Keep Scheduled End (25% Refund)
                        </Button>
                    </div>
                </div>
            )}

            {isPeerConnected && sessionData?.providerJoinedLate && sessionData?.extensionAccepted === true && (
                <div className="relative z-20 flex items-center gap-2 px-4 py-1.5 bg-emerald-950/90 border-b border-emerald-500/30 text-emerald-200 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Session extended by {sessionData.extensionMinutes || sessionData.providerLateMinutes} minutes to ensure full consultation delivery.</span>
                </div>
            )}

            {isPeerConnected && sessionData?.providerJoinedLate && sessionData?.extensionAccepted === false && (
                <div className="relative z-20 flex items-center gap-2 px-4 py-1.5 bg-blue-950/90 border-b border-blue-500/30 text-blue-200 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5 text-blue-400" />
                    <span>25% refund will be deposited to your wallet when this consultation concludes. Scheduled end time remains unchanged.</span>
                </div>
            )}

            {/* ── MAIN STAGE ── */}
            <main className="relative flex-1 w-full h-full overflow-hidden p-2 sm:p-4 flex items-center justify-center">
                {/* CASE 1: WAITING FOR PEER TO JOIN (Google Meet Waiting Room) */}
                {!isPeerConnected && localParticipant && (
                    <div className="relative w-full h-full rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 flex items-center justify-center">
                        {/* Background local camera preview */}
                        <ParticipantView
                            participant={localParticipant}
                            VideoPlaceholder={BrandVideoPlaceholder}
                            className="w-full h-full object-cover opacity-60 filter blur-[1px]"
                        />

                        {/* Floating Centered Google Meet Waiting Card */}
                        <div className="absolute z-20 max-w-md w-[90%] rounded-3xl bg-neutral-950/85 backdrop-blur-2xl border border-white/15 p-6 sm:p-8 shadow-2xl text-center flex flex-col items-center">
                            {/* Animated Sonar Radar Rings */}
                            <div className="relative flex items-center justify-center my-4">
                                <span className="absolute w-28 h-28 rounded-full bg-[#FFDB58]/20 animate-radar-1" />
                                <span className="absolute w-24 h-24 rounded-full bg-[#FFDB58]/30 animate-radar-2" />
                                <span className="absolute w-20 h-20 rounded-full bg-emerald-500/20 animate-radar-3" />

                                <div className="relative w-16 h-16 rounded-full bg-gradient-to-tr from-[#FFDB58] to-[#E5A800] text-neutral-900 font-bold text-2xl flex items-center justify-center shadow-lg border-2 border-white/30">
                                    <BellRing className="w-8 h-8 text-neutral-900" />
                                </div>
                            </div>

                            <h2 className="text-lg sm:text-xl font-bold text-white tracking-tight mb-1">
                                Waiting for {meta.expertName} to join…
                            </h2>
                            <p className="text-xs sm:text-sm text-neutral-400 mb-2 max-w-xs">
                                We’ve sent a ringing alert to their device. You’ll be connected automatically as soon as they tap in.
                            </p>
                            <p className="text-[11px] font-mono text-amber-300/80 mb-6">
                                Waiting time: {Math.floor(waitElapsedSeconds / 60)}:{String(waitElapsedSeconds % 60).padStart(2, "0")}
                            </p>

                            {/* Action Buttons: Ring Again or Claim No-Show Refund */}
                            <div className="flex flex-col items-center gap-2.5 w-full">
                                {waitElapsedSeconds >= 600 ? (
                                    <Button
                                        type="button"
                                        onClick={handleClaimNoShow}
                                        disabled={resolvingNoShow}
                                        className="w-full px-6 py-2.5 rounded-full bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs sm:text-sm shadow-lg shadow-rose-500/20 flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-95"
                                    >
                                        <AlertTriangle className="w-4 h-4" />
                                        <span>{resolvingNoShow ? "Processing Refund..." : "Claim 100% Refund (No-Show)"}</span>
                                    </Button>
                                ) : (
                                    <Button
                                        type="button"
                                        onClick={handleRingAgain}
                                        disabled={ringCooldown > 0}
                                        className="w-full sm:w-auto px-6 py-2.5 rounded-full bg-[#FFDB58] hover:bg-[#F59E0B] text-neutral-900 font-semibold text-xs sm:text-sm shadow-lg shadow-[#FFDB58]/20 flex items-center justify-center gap-2 cursor-pointer transition-transform active:scale-95"
                                    >
                                        <BellRing className="w-4 h-4" />
                                        <span>
                                            {ringCooldown > 0 ? `Ring again in ${ringCooldown}s` : `Ring ${meta.expertName} again`}
                                        </span>
                                    </Button>
                                )}
                            </div>
                        </div>

                        {/* Local Tile Mini Overlay */}
                        <TileOverlay participant={localParticipant} />
                    </div>
                )}

                {/* CASE 2: BOTH CONNECTED (Google Meet / Zoom 1-on-1 Presentation) */}
                {isPeerConnected && localParticipant && (
                    <div className="relative w-full h-full">
                        {/* SUB-CASE A: SPEAKER / FOCUS VIEW (Default Google Meet 1:1) */}
                        {viewMode === "speaker" && remoteParticipants[0] && (
                            <div className="relative w-full h-full rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 shadow-2xl">
                                {/* Dominant Remote Participant Tile */}
                                <ParticipantView
                                    participant={remoteParticipants[0]}
                                    VideoPlaceholder={BrandVideoPlaceholder}
                                    className="w-full h-full object-cover"
                                />
                                <TileOverlay participant={remoteParticipants[0]} />

                                {/* Sleek Floating Picture-in-Picture Local Participant Tile */}
                                <div className="absolute bottom-20 right-4 z-20 w-36 sm:w-56 aspect-[4/3] rounded-2xl overflow-hidden bg-neutral-950 border-2 border-white/20 shadow-2xl transition-all duration-300 hover:scale-105 hover:border-[#FFDB58]">
                                    <ParticipantView
                                        participant={localParticipant}
                                        VideoPlaceholder={BrandVideoPlaceholder}
                                        className="w-full h-full object-cover"
                                    />
                                    <TileOverlay participant={localParticipant} />
                                </div>
                            </div>
                        )}

                        {/* SUB-CASE B: GRID VIEW (Side-by-Side 50/50) */}
                        {viewMode === "grid" && (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4 w-full h-full">
                                {visibleParticipants.slice(0, 2).map((p) => (
                                    <div
                                        key={p.sessionId}
                                        className="relative w-full h-full rounded-2xl overflow-hidden bg-neutral-900 border border-white/10 shadow-2xl"
                                    >
                                        <ParticipantView
                                            participant={p}
                                            VideoPlaceholder={BrandVideoPlaceholder}
                                            className="w-full h-full object-cover"
                                        />
                                        <TileOverlay participant={p} />
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>
                )}
            </main>

            {/* Speaking while muted banner */}
            {isMicMuted && isLocalSpeaking && (
                <div className="absolute top-16 left-1/2 -translate-x-1/2 z-30 animate-in fade-in slide-in-from-top-2 duration-200">
                    <div className="flex items-center gap-2 px-4 py-2 rounded-full bg-red-600/90 text-white text-xs font-semibold backdrop-blur-md shadow-xl border border-red-400/30">
                        <MicOff className="w-4 h-4 text-white" />
                        <span>Your microphone is muted. Click mic to unmute.</span>
                        <button
                            type="button"
                            onClick={() => call?.microphone.toggle()}
                            className="ml-1 underline font-bold hover:text-neutral-200 cursor-pointer"
                        >
                            Unmute
                        </button>
                    </div>
                </div>
            )}

            {/* ── CONSULTATION INFO DRAWER / POPOVER ── */}
            {isInfoOpen && (
                <div className="absolute top-16 right-4 z-40 w-80 rounded-2xl bg-neutral-900/95 backdrop-blur-2xl border border-white/15 p-5 shadow-2xl text-white animate-in fade-in slide-in-from-top-4 duration-200">
                    <div className="flex items-center justify-between pb-3 border-b border-white/10">
                        <h3 className="font-semibold text-sm text-[#FFDB58] flex items-center gap-1.5">
                            <Info className="w-4 h-4" />
                            <span>Consultation Details</span>
                        </h3>
                        <button
                            type="button"
                            onClick={() => setIsInfoOpen(false)}
                            className="text-neutral-400 hover:text-white text-xs p-1"
                        >
                            ✕
                        </button>
                    </div>

                    <div className="mt-3 space-y-3 text-xs">
                        <div className="flex items-start gap-2.5">
                            <UserIcon className="w-4 h-4 text-neutral-400 mt-0.5" />
                            <div>
                                <p className="text-neutral-400">Field Expert</p>
                                <p className="font-medium text-white text-sm">{meta.expertName}</p>
                            </div>
                        </div>

                        {meta.preferredDate && (
                            <div className="flex items-start gap-2.5">
                                <Calendar className="w-4 h-4 text-neutral-400 mt-0.5" />
                                <div>
                                    <p className="text-neutral-400">Scheduled Time</p>
                                    <p className="font-medium text-white">
                                        {meta.preferredDate} {meta.preferredTime ? `at ${meta.preferredTime}` : ""}
                                    </p>
                                </div>
                            </div>
                        )}

                        <div className="flex items-start gap-2.5">
                            <Clock className="w-4 h-4 text-neutral-400 mt-0.5" />
                            <div>
                                <p className="text-neutral-400">Booked Duration</p>
                                <p className="font-medium text-white">
                                    {meta.hours ?? 1} hour{(meta.hours ?? 1) > 1 ? "s" : ""}
                                </p>
                            </div>
                        </div>

                        <div className="pt-2 border-t border-white/10 flex items-center justify-between">
                            <span className="text-neutral-400">Booking ID</span>
                            <button
                                type="button"
                                onClick={handleCopyId}
                                className="flex items-center gap-1 font-mono text-[11px] bg-white/5 hover:bg-white/10 px-2 py-1 rounded-md text-neutral-200 transition-colors cursor-pointer"
                            >
                                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                                <span>{orderId.slice(0, 8)}…</span>
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ── FLOATING BOTTOM CONTROLS DOCK (Google Meet / Zoom Signature Dock) ── */}
            <footer className="relative z-20 flex justify-center pb-5 pt-2 px-4 pointer-events-none">
                <nav
                    aria-label="Call controls"
                    className="pointer-events-auto flex items-center gap-2 sm:gap-3 px-4 py-2.5 rounded-full bg-neutral-900/90 backdrop-blur-2xl border border-white/15 shadow-2xl shadow-black/80"
                >
                    {/* Microphone Toggle */}
                    <button
                        type="button"
                        onClick={() => call?.microphone.toggle()}
                        title={isMicMuted ? "Turn on microphone" : "Turn off microphone"}
                        aria-label={isMicMuted ? "Unmute microphone" : "Mute microphone"}
                        className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                            isMicMuted
                                ? "bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/30"
                                : "bg-white/10 hover:bg-white/20 text-white"
                        }`}
                    >
                        {isMicMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                    </button>

                    {/* Camera Toggle */}
                    <button
                        type="button"
                        onClick={() => call?.camera.toggle()}
                        title={isCameraMuted ? "Turn on camera" : "Turn off camera"}
                        aria-label={isCameraMuted ? "Start video" : "Stop video"}
                        className={`w-11 h-11 sm:w-12 sm:h-12 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                            isCameraMuted
                                ? "bg-red-600 hover:bg-red-500 text-white shadow-lg shadow-red-600/30"
                                : "bg-white/10 hover:bg-white/20 text-white"
                        }`}
                    >
                        {isCameraMuted ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                    </button>

                    {/* Screen Share Toggle */}
                    <button
                        type="button"
                        onClick={() => call?.screenShare.toggle()}
                        title={!isScreenShareMuted ? "Stop sharing screen" : "Share screen"}
                        aria-label="Share screen"
                        className={`hidden sm:flex w-11 h-11 sm:w-12 sm:h-12 rounded-full items-center justify-center transition-all cursor-pointer ${
                            !isScreenShareMuted
                                ? "bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/30"
                                : "bg-white/10 hover:bg-white/20 text-white"
                        }`}
                    >
                        {!isScreenShareMuted ? <MonitorOff className="w-5 h-5" /> : <Monitor className="w-5 h-5" />}
                    </button>

                    {/* Camera Flip / Switch (Mobile camera) */}
                    <button
                        type="button"
                        onClick={() => call?.camera.flip().catch(() => {})}
                        title="Switch camera"
                        aria-label="Switch camera"
                        className="flex w-11 h-11 sm:w-12 sm:h-12 rounded-full items-center justify-center bg-white/10 hover:bg-white/20 text-white transition-all cursor-pointer"
                    >
                        <SwitchCamera className="w-5 h-5" />
                    </button>

                    <div className="w-[1px] h-6 bg-white/15 mx-1" />

                    {/* Leave / End Call Button (Distinctive Red Pill) */}
                    <button
                        type="button"
                        onClick={() => setConfirmLeaveOpen(true)}
                        title="Leave consultation call"
                        aria-label="Leave call"
                        className="px-5 py-2.5 sm:px-6 sm:py-3 rounded-full bg-red-600 hover:bg-red-500 text-white font-medium text-xs sm:text-sm shadow-xl shadow-red-600/40 flex items-center gap-2 cursor-pointer transition-transform hover:scale-105 active:scale-95"
                    >
                        <PhoneOff className="w-4 h-4 sm:w-5 sm:h-5" />
                        <span>Leave</span>
                    </button>
                </nav>
            </footer>

            {/* Leave Confirmation Dialog */}
            {confirmLeaveOpen && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in">
                    <div className="w-full max-w-sm rounded-3xl bg-neutral-900 border border-white/10 p-6 shadow-2xl text-center space-y-4">
                        <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 text-red-400 flex items-center justify-center mx-auto">
                            <PhoneOff className="w-7 h-7" />
                        </div>
                        <div>
                            <h3 className="text-base font-extrabold text-white">Leave Consultation Room?</h3>
                            <p className="text-xs text-neutral-400 mt-1 leading-relaxed">
                                You can return and rejoin this consultation call at any time while your scheduled session is active.
                            </p>
                        </div>
                        <div className="grid grid-cols-2 gap-3 pt-2">
                            <Button
                                variant="outline"
                                onClick={() => setConfirmLeaveOpen(false)}
                                className="h-11 rounded-xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-semibold text-xs cursor-pointer"
                            >
                                Stay in Call
                            </Button>
                            <Button
                                onClick={() => {
                                    setConfirmLeaveOpen(false);
                                    call?.leave().catch(() => {});
                                }}
                                className="h-11 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-xs shadow-lg shadow-red-600/30 cursor-pointer"
                            >
                                Leave Room
                            </Button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default ConsultationCallPage;
