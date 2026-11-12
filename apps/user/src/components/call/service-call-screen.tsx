/**
 * ServiceCallScreen — Full-screen audio call powered by Stream Video SDK.
 *
 * Replaces the old OrderCallModal which only did Firestore signalling with no
 * real audio. This component:
 *  • Mints a Stream Video token via `getServiceCallToken` Cloud Function
 *  • Creates/joins a Stream call (`default` type, id `service-{orderId}`)
 *  • Provides real WebRTC audio with mute and speaker controls
 *  • Renders as a full-screen overlay (above all routes) or a floating PiP pill
 *  • Handles iOS Safari autoplay restrictions
 */
import { useEffect, useState, useRef, useCallback } from "react";
import {
    StreamVideoClient,
    StreamVideo,
    StreamCall,
    Call,
} from "@stream-io/video-react-sdk";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import { httpsCallable } from "firebase/functions";
import {
    doc,
    setDoc,
    updateDoc,
    deleteDoc,
    onSnapshot,
    serverTimestamp,
} from "firebase/firestore";
import { db, functions } from "@/config/firebase";
import { ringtoneManager } from "@/lib/audio-ringtone";
import {
    PhoneCall,
    PhoneOff,
    Mic,
    MicOff,
    Volume2,
    VolumeX,
    Minimize2,
    Maximize2,
    ShieldCheck,
    Smartphone,
} from "lucide-react";
import { MiniSpinner } from "@/components/ui/mini-spinner";

/* ── Types ──────────────────────────────────────────────────────────────── */

export interface CallPeer {
    id: string;
    name: string;
    phone?: string;
    photo?: string;
    role: "provider" | "customer";
}

interface ServiceCallScreenProps {
    orderId: string;
    currentUser: {
        uid: string;
        displayName?: string;
        photoURL?: string;
    };
    peer: CallPeer;
    isInitiator: boolean;
    onClose: () => void;
}

/* ── Helpers ────────────────────────────────────────────────────────────── */

const CALL_TYPE = "default";
const callIdFor = (orderId: string) => `consult-${orderId}`;

function formatDuration(sec: number) {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
}

/* ── Component ──────────────────────────────────────────────────────────── */

export function ServiceCallScreen({
    orderId,
    currentUser,
    peer,
    isInitiator,
    onClose,
}: ServiceCallScreenProps) {
    // Call lifecycle
    const [phase, setPhase] = useState<"connecting" | "ringing" | "connected" | "ended">(
        isInitiator ? "ringing" : "ringing"
    );
    const [minimized, setMinimized] = useState(false);

    // Stream SDK state
    const [streamClient, setStreamClient] = useState<StreamVideoClient | null>(null);
    const [streamCall, setStreamCall] = useState<Call | null>(null);
    const [tokenError, setTokenError] = useState<string | null>(null);

    // Audio controls
    const [muted, setMuted] = useState(false);
    const [speakerOn, setSpeakerOn] = useState(true);

    // Timer
    const [secondsElapsed, setSecondsElapsed] = useState(0);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const cleanedUp = useRef(false);
    const streamSetupStarted = useRef(false);

    const peerInitial = (peer.name || "P").charAt(0).toUpperCase();

    // ── 1. Firestore signalling: create or watch the activeCalls document ──
    useEffect(() => {
        if (!orderId) return;

        const callDocRef = doc(db, "activeCalls", orderId);

        if (isInitiator) {
            // Write the signalling doc so the receiver's CallProvider picks it up
            setDoc(callDocRef, {
                orderId,
                callerId: currentUser.uid,
                callerName: currentUser.displayName || "Customer",
                callerPhoto: currentUser.photoURL || "",
                callerRole: "customer",
                receiverId: peer.id,
                receiverName: peer.name,
                status: "ringing",
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            }).catch(console.error);
        }

        // Listen for status changes
        const unsub = onSnapshot(callDocRef, (snap) => {
            if (!snap.exists()) {
                ringtoneManager.stopAll();
                setPhase("ended");
                return;
            }
            const data = snap.data();
            if (data.status === "connected") {
                ringtoneManager.stopAll();
                setPhase("connected");
            } else if (data.status === "ended") {
                ringtoneManager.stopAll();
                setPhase("ended");
            }
        });

        return () => unsub();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderId]);

    // ── 2. Ringtone management ──
    useEffect(() => {
        if (phase === "ringing") {
            if (isInitiator) {
                ringtoneManager.playOutgoingRingback();
            } else {
                ringtoneManager.playIncomingRingtone();
            }
        } else {
            ringtoneManager.stopAll();
        }
        return () => ringtoneManager.stopAll();
    }, [phase, isInitiator]);

    // ── 3. Mint Stream token and join call ──
    // For initiator: join immediately (so audio is ready when receiver picks up)
    // For receiver: join when phase becomes "connected"
    useEffect(() => {
        if (streamSetupStarted.current) return;
        if (isInitiator && phase !== "ringing") return;
        if (!isInitiator && phase !== "connected") return;

        streamSetupStarted.current = true;
        let cancelled = false;
        let localClient: StreamVideoClient | null = null;
        let localCall: Call | null = null;

        (async () => {
            try {
                const getToken = httpsCallable<
                    { orderId?: string; requestId?: string },
                    { apiKey: string; token: string; userId: string; callId?: string }
                >(functions, "getServiceCallToken");

                const result = await getToken({ orderId, requestId: orderId });
                if (cancelled) return;

                const { apiKey, token, userId, callId } = result.data;
                const activeCallId = callId || callIdFor(orderId);

                // Fresh client instance avoids stale/disconnected singleton issues
                const client = new StreamVideoClient({
                    apiKey: apiKey.trim(),
                    user: { id: userId.trim(), name: currentUser.displayName || "User" },
                    token: token.trim(),
                });
                localClient = client;

                const call = client.call(CALL_TYPE, activeCallId);
                localCall = call;

                let joined = false;
                let lastErr: any = null;
                for (let attempt = 0; attempt < 2 && !joined && !cancelled; attempt++) {
                    try {
                        await call.join({ create: true });
                        joined = true;
                    } catch (err) {
                        lastErr = err;
                        if (attempt === 0 && !cancelled) {
                            console.warn("Retrying Stream call.join in 600ms...", err);
                            await new Promise((r) => setTimeout(r, 600));
                        }
                    }
                }

                if (!joined && lastErr) {
                    throw lastErr;
                }

                // Audio-only: disable camera
                await call.camera.disable().catch(() => undefined);

                if (cancelled) {
                    await call.leave().catch(() => undefined);
                    await client.disconnectUser().catch(() => undefined);
                    return;
                }

                setStreamClient(client);
                setStreamCall(call);
            } catch (e: any) {
                console.error("Failed to join Stream call:", e);
                if (!cancelled) {
                    setTokenError(e?.message || "Could not connect audio");
                }
            }
        })();

        return () => {
            cancelled = true;
            localCall?.leave().catch(() => undefined);
            localClient?.disconnectUser().catch(() => undefined);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase, orderId]);

    // ── 4. Duration timer ──
    useEffect(() => {
        if (phase === "connected") {
            setSecondsElapsed(0);
            timerRef.current = setInterval(() => setSecondsElapsed((p) => p + 1), 1000);
        } else {
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
        }
        return () => {
            if (timerRef.current) {
                clearInterval(timerRef.current);
                timerRef.current = null;
            }
        };
    }, [phase]);

    // ── 5. Cleanup on unmount ──
    useEffect(() => {
        return () => {
            if (cleanedUp.current) return;
            cleanedUp.current = true;
            ringtoneManager.stopAll();
            if (timerRef.current) clearInterval(timerRef.current);
        };
    }, []);

    // ── 6. Auto-close after ended ──
    useEffect(() => {
        if (phase === "ended") {
            const t = setTimeout(() => handleHangUp(), 1500);
            return () => clearTimeout(t);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [phase]);

    // ── Actions ──

    const handleAcceptCall = useCallback(async () => {
        ringtoneManager.stopAll();
        try {
            await updateDoc(doc(db, "activeCalls", orderId), {
                status: "connected",
                connectedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
            setPhase("connected");
        } catch (err) {
            console.error("Failed to accept call:", err);
        }
    }, [orderId]);

    const handleHangUp = useCallback(async () => {
        ringtoneManager.stopAll();
        setPhase("ended");

        if (streamCall) {
            try { await streamCall.leave(); } catch { /* ignore */ }
        }

        try {
            await updateDoc(doc(db, "activeCalls", orderId), {
                status: "ended",
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
        } catch { /* ignore */ }

        setTimeout(async () => {
            try { await deleteDoc(doc(db, "activeCalls", orderId)); } catch { /* ignore */ }
            onClose();
        }, 600);
    }, [orderId, streamCall, onClose]);

    const toggleMute = useCallback(async () => {
        if (!streamCall) return;
        try {
            if (muted) {
                await streamCall.microphone.enable();
            } else {
                await streamCall.microphone.disable();
            }
            setMuted(!muted);
        } catch (e) {
            console.warn("Mic toggle error:", e);
        }
    }, [streamCall, muted]);

    const toggleSpeaker = useCallback(async () => {
        // Toggle speaker by muting/unmuting all audio/video elements
        const audioElements = document.querySelectorAll("audio, video");
        audioElements.forEach((el) => {
            (el as HTMLMediaElement).muted = speakerOn;
        });
        setSpeakerOn(!speakerOn);
    }, [speakerOn]);

    // ── PiP (minimized) floating button ──
    if (minimized && phase === "connected") {
        return (
            <div
                onClick={() => setMinimized(false)}
                className="fixed bottom-24 right-4 z-[9999] flex items-center gap-2 px-4 py-2.5 rounded-full bg-emerald-600 text-white shadow-2xl cursor-pointer hover:bg-emerald-700 transition-all animate-pulse"
                style={{ WebkitTapHighlightColor: "transparent" }}
            >
                <PhoneCall className="w-4 h-4" />
                <span className="text-sm font-bold font-mono">{formatDuration(secondsElapsed)}</span>
                <span className="text-xs opacity-80">{peer.name}</span>
                <Maximize2 className="w-3.5 h-3.5 opacity-60" />
            </div>
        );
    }

    // ── Full-screen call UI ──
    const content = (
        <div className="px-safe fixed inset-0 z-[9998] flex flex-col bg-gradient-to-b from-slate-900 via-slate-950 to-black text-white">
            {/* Top Bar */}
            <div className="flex items-center justify-between px-5 pt-[env(safe-area-inset-top,12px)] pb-3">
                <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-400" />
                    <span className="text-[11px] text-slate-400 font-medium">Encrypted Audio Call</span>
                </div>
                <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-slate-500">
                        #{orderId.slice(-6).toUpperCase()}
                    </span>
                    {phase === "connected" && (
                        <button
                            onClick={() => setMinimized(true)}
                            className="p-1.5 rounded-lg bg-slate-800/50 hover:bg-slate-700 transition-colors"
                            aria-label="Minimize call"
                        >
                            <Minimize2 className="w-4 h-4 text-slate-300" />
                        </button>
                    )}
                </div>
            </div>

            {/* Center: Avatar & Status */}
            <div className="flex-1 flex flex-col items-center justify-center px-6">
                <div className="relative mb-8">
                    {phase === "ringing" && (
                        <>
                            <div className="absolute -inset-5 rounded-full border-2 border-amber-400/40 animate-ping" />
                            <div className="absolute -inset-10 rounded-full border border-amber-400/20 animate-pulse" />
                        </>
                    )}
                    {phase === "connected" && (
                        <div className="absolute -inset-3 rounded-full border-2 border-emerald-500/50 animate-pulse" />
                    )}
                    {phase === "connecting" && (
                        <div className="absolute -inset-3 rounded-full border-2 border-blue-500/40 animate-pulse" />
                    )}

                    {peer.photo ? (
                        <img
                            src={peer.photo}
                            alt={peer.name}
                            className="w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover ring-4 ring-amber-400/80 shadow-2xl relative z-10"
                        />
                    ) : (
                        <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-gradient-to-tr from-amber-400 to-yellow-300 text-slate-950 font-black text-4xl flex items-center justify-center ring-4 ring-amber-400/80 shadow-2xl relative z-10">
                            {peerInitial}
                        </div>
                    )}
                </div>

                <h2 className="text-2xl sm:text-3xl font-black tracking-tight mb-1">{peer.name}</h2>
                <p className="text-xs uppercase tracking-widest font-semibold text-amber-400 mb-4">
                    {peer.role === "provider" ? "Service Specialist" : "Client"}
                </p>

                {phase === "connecting" && (
                    <div className="flex items-center gap-2 text-sm text-slate-400">
                        <MiniSpinner size="sm" />
                        <span>Setting up audio...</span>
                    </div>
                )}
                {phase === "ringing" && (
                    <div className="flex items-center gap-2 text-sm text-slate-300">
                        <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                        <span>{isInitiator ? "Ringing specialist..." : "Incoming audio call..."}</span>
                    </div>
                )}
                {phase === "connected" && (
                    <div className="flex flex-col items-center gap-1">
                        <span className="text-3xl sm:text-4xl font-mono font-bold text-emerald-400 tracking-wider">
                            {formatDuration(secondsElapsed)}
                        </span>
                        <span className="text-[11px] text-slate-500">
                            {streamCall ? "Voice HD · Connected" : "Connected"}
                        </span>
                    </div>
                )}
                {phase === "ended" && (
                    <p className="text-sm font-semibold text-rose-400">Call Ended</p>
                )}
                {tokenError && (
                    <p className="text-xs text-rose-400 mt-2 text-center max-w-[260px]">{tokenError}</p>
                )}
            </div>

            {/* Bottom Controls */}
            <div className="px-6 pb-[env(safe-area-inset-bottom,24px)] space-y-4">
                {/* Incoming: Accept / Decline */}
                {phase === "ringing" && !isInitiator && (
                    <div className="flex items-center justify-center gap-10">
                        <div className="flex flex-col items-center gap-1.5">
                            <button
                                onClick={handleHangUp}
                                className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all"
                                aria-label="Decline"
                            >
                                <PhoneOff className="w-7 h-7" />
                            </button>
                            <span className="text-xs text-slate-400">Decline</span>
                        </div>
                        <div className="flex flex-col items-center gap-1.5">
                            <button
                                onClick={handleAcceptCall}
                                className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all animate-bounce"
                                aria-label="Accept"
                            >
                                <PhoneCall className="w-7 h-7" />
                            </button>
                            <span className="text-xs text-slate-300 font-bold">Accept</span>
                        </div>
                    </div>
                )}

                {/* Outgoing: Cancel */}
                {phase === "ringing" && isInitiator && (
                    <div className="flex flex-col items-center gap-3">
                        <button
                            onClick={handleHangUp}
                            className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all"
                            aria-label="Cancel"
                        >
                            <PhoneOff className="w-7 h-7" />
                        </button>
                        <span className="text-xs text-slate-400 font-medium">Cancel Call</span>
                    </div>
                )}

                {/* Connected controls */}
                {phase === "connected" && (
                    <div className="flex items-center justify-center gap-5">
                        <button
                            onClick={toggleMute}
                            className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${
                                muted
                                    ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                                    : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                            }`}
                            aria-label={muted ? "Unmute" : "Mute"}
                        >
                            {muted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
                        </button>

                        <button
                            onClick={handleHangUp}
                            className="rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-all"
                            style={{ width: 72, height: 72 }}
                            aria-label="Hang Up"
                        >
                            <PhoneOff className="w-8 h-8" />
                        </button>

                        <button
                            onClick={toggleSpeaker}
                            className={`w-14 h-14 rounded-full flex items-center justify-center transition-all ${
                                !speakerOn
                                    ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                                    : "bg-slate-800 hover:bg-slate-700 text-emerald-400"
                            }`}
                            aria-label={speakerOn ? "Speaker Off" : "Speaker On"}
                        >
                            {speakerOn ? <Volume2 className="w-6 h-6" /> : <VolumeX className="w-6 h-6" />}
                        </button>
                    </div>
                )}

                {/* Connecting */}
                {phase === "connecting" && (
                    <div className="flex flex-col items-center gap-3">
                        <button
                            onClick={handleHangUp}
                            className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg transition-all"
                            aria-label="Cancel"
                        >
                            <PhoneOff className="w-7 h-7" />
                        </button>
                        <span className="text-xs text-slate-400">Cancel</span>
                    </div>
                )}

                {/* Cellular fallback */}
                {peer.phone && (
                    <div className="pt-3 border-t border-slate-800/50 text-center">
                        <a
                            href={`tel:${peer.phone}`}
                            className="inline-flex items-center gap-2 text-xs font-semibold text-amber-400 hover:text-amber-300 py-1.5 px-3 rounded-xl hover:bg-slate-900/50 transition-colors"
                            onClick={() => ringtoneManager.stopAll()}
                        >
                            <Smartphone className="w-3.5 h-3.5" />
                            <span>Call via Cellular ({peer.phone})</span>
                        </a>
                    </div>
                )}
            </div>
        </div>
    );

    // Wrap in Stream providers if client is ready
    if (streamClient && streamCall) {
        return (
            <StreamVideo client={streamClient}>
                <StreamCall call={streamCall}>
                    {content}
                </StreamCall>
            </StreamVideo>
        );
    }

    return content;
}
