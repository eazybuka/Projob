import { useEffect, useState, useRef } from "react";
import {
    Dialog,
    DialogContent,
    DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import {
    PhoneCall,
    PhoneOff,
    Mic,
    MicOff,
    Volume2,
    ShieldCheck,
    Smartphone,
} from "lucide-react";
import { doc, onSnapshot, setDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
import { db } from "@/config/firebase.ts";
import { ringtoneManager } from "@/lib/audio-ringtone.ts";

export interface CallPeer {
    id: string;
    name: string;
    phone?: string;
    photo?: string;
    role: "customer" | "provider";
}

interface OrderCallModalProps {
    orderId: string;
    currentUser: {
        uid: string;
        displayName?: string;
        photoURL?: string;
    };
    peer: CallPeer;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    isInitiator?: boolean;
}

export function OrderCallModal({
    orderId,
    currentUser,
    peer,
    open,
    onOpenChange,
    isInitiator = false,
}: OrderCallModalProps) {
    const [callStatus, setCallStatus] = useState<"idle" | "ringing" | "connected" | "ended">("idle");
    const [muted, setMuted] = useState(false);
    const [secondsElapsed, setSecondsElapsed] = useState(0);
    const [isCaller, setIsCaller] = useState(isInitiator);
    const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

    const formatDuration = (sec: number) => {
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        return `${m.toString().padStart(2, "0")}:${s.toString().padStart(2, "0")}`;
    };

    // 1. Listen for active call state on Firestore
    useEffect(() => {
        if (!orderId || !open) return;

        const callDocRef = doc(db, "activeCalls", orderId);
        const unsub = onSnapshot(callDocRef, (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                const status = data.status as "ringing" | "connected" | "ended";
                const callerId = data.callerId;
                const callerRole = data.callerRole as "provider" | "customer" | undefined;

                // In the provider app:
                // 1. If callerRole is "customer", this is 100% an incoming call (we are the receiver).
                // 2. If isInitiator is true, we clicked "Call" in this tab (we are the caller).
                // 3. Otherwise, check callerId === currentUser.uid.
                const computedIsCaller = isInitiator || (
                    callerRole === "customer" ? false :
                    callerRole === "provider" ? true :
                    callerId === currentUser.uid
                );

                setCallStatus(status);
                setIsCaller(computedIsCaller);

                if (status === "ringing") {
                    if (computedIsCaller) {
                        ringtoneManager.playOutgoingRingback();
                    } else {
                        ringtoneManager.playIncomingRingtone();
                    }
                } else if (status === "connected") {
                    ringtoneManager.stopAll();
                } else if (status === "ended") {
                    ringtoneManager.stopAll();
                    setTimeout(() => {
                        onOpenChange(false);
                    }, 1200);
                }
            } else if (!isInitiator) {
                // If doc removed
                ringtoneManager.stopAll();
                setCallStatus("idle");
            }
        }, (err) => {
            console.warn("Provider active call listener:", err);
        });

        return () => {
            unsub();
            ringtoneManager.stopAll();
        };
    }, [orderId, open, currentUser.uid, isInitiator, onOpenChange]);

    // 2. Duration timer when connected
    useEffect(() => {
        if (callStatus === "connected") {
            setSecondsElapsed(0);
            timerRef.current = setInterval(() => {
                setSecondsElapsed((prev) => prev + 1);
            }, 1000);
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
    }, [callStatus]);

    // Start call if opening as initiator
    useEffect(() => {
        if (open && isInitiator) {
            const startCall = async () => {
                try {
                    const callDocRef = doc(db, "activeCalls", orderId);
                    await setDoc(callDocRef, {
                        orderId,
                        callerId: currentUser.uid,
                        callerName: currentUser.displayName || "Specialist",
                        callerPhoto: currentUser.photoURL || "",
                        callerRole: "provider",
                        receiverId: peer.id,
                        receiverName: peer.name,
                        status: "ringing",
                        createdAt: serverTimestamp(),
                        updatedAt: serverTimestamp(),
                    });
                } catch (err) {
                    console.error("Failed to start call:", err);
                }
            };
            startCall();
        }
    }, [open, isInitiator, orderId, currentUser, peer]);

    // Handle user actions
    const handleAcceptCall = async () => {
        try {
            ringtoneManager.stopAll();
            const callDocRef = doc(db, "activeCalls", orderId);
            await updateDoc(callDocRef, {
                status: "connected",
                connectedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
        } catch (err) {
            console.error("Failed to accept call:", err);
        }
    };

    const handleEndOrDeclineCall = async () => {
        ringtoneManager.stopAll();
        try {
            const callDocRef = doc(db, "activeCalls", orderId);
            await updateDoc(callDocRef, {
                status: "ended",
                endedAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
            });
        } catch (err) {
            console.error("Failed to end call:", err);
        }
        setTimeout(async () => {
            try {
                await deleteDoc(doc(db, "activeCalls", orderId));
            } catch {
                // Ignore cleanup error
            }
            onOpenChange(false);
        }, 800);
    };

    const peerInitial = (peer.name || "C").charAt(0).toUpperCase();

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-md p-0 overflow-hidden border-0 rounded-3xl bg-slate-950 text-white shadow-2xl">
                <DialogTitle className="sr-only">In-App Voice Call</DialogTitle>
                <div className="relative p-6 sm:p-8 flex flex-col items-center justify-between min-h-[440px] bg-radial from-slate-900 via-slate-950 to-black">
                    {/* Top Bar: Security Badge */}
                    <div className="w-full flex items-center justify-between">
                        <Badge variant="outline" className="border-slate-800 bg-slate-900/80 text-slate-300 text-[11px] gap-1 px-2.5 py-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                            Direct In-App Audio
                        </Badge>
                        <span className="text-xs font-mono font-medium text-slate-400">
                            Order #{orderId.slice(-6).toUpperCase()}
                        </span>
                    </div>

                    {/* Center: Avatar & Call State */}
                    <div className="flex flex-col items-center text-center my-auto">
                        {/* Animated Ripple Rings when Ringing */}
                        <div className="relative mb-6">
                            {callStatus === "ringing" && (
                                <>
                                    <div className="absolute -inset-4 rounded-full border-2 border-emerald-400/40 animate-ping" />
                                    <div className="absolute -inset-8 rounded-full border border-emerald-400/20 animate-pulse" />
                                </>
                            )}
                            {callStatus === "connected" && (
                                <div className="absolute -inset-2 rounded-full border-2 border-emerald-500/50 animate-pulse" />
                            )}

                            {peer.photo ? (
                                <img
                                    src={peer.photo}
                                    alt={peer.name}
                                    className="w-24 h-24 sm:w-28 sm:h-28 rounded-full object-cover ring-4 ring-emerald-400/80 shadow-2xl relative z-10"
                                />
                            ) : (
                                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-tr from-emerald-500 to-teal-400 text-slate-950 font-black text-3xl sm:text-4xl flex items-center justify-center ring-4 ring-emerald-400/80 shadow-2xl relative z-10">
                                    {peerInitial}
                                </div>
                            )}
                        </div>

                        <h3 className="text-xl sm:text-2xl font-black tracking-tight text-white mb-1">
                            {peer.name}
                        </h3>
                        <p className="text-xs uppercase tracking-wider font-semibold text-emerald-400 mb-3">
                            {peer.role === "customer" ? "Booking Customer" : "Specialist"}
                        </p>

                        {/* Status Label or Duration */}
                        {callStatus === "ringing" && (
                            <div className="flex items-center gap-2 text-sm text-slate-300">
                                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                                <span>{isCaller ? "Calling customer..." : "Incoming Audio Call..."}</span>
                            </div>
                        )}

                        {callStatus === "connected" && (
                            <div className="flex flex-col items-center gap-1">
                                <span className="text-2xl sm:text-3xl font-mono font-bold text-emerald-400 tracking-wider">
                                    {formatDuration(secondsElapsed)}
                                </span>
                                <span className="text-[11px] text-slate-400">Call in progress · Voice HD</span>
                            </div>
                        )}

                        {callStatus === "ended" && (
                            <p className="text-sm font-semibold text-rose-400">Call Ended</p>
                        )}
                    </div>

                    {/* Bottom Action Controls */}
                    <div className="w-full space-y-4 mt-6">
                        {/* 1. Incoming Call Action Buttons */}
                        {callStatus === "ringing" && !isCaller && (
                            <div className="flex items-center justify-center gap-8">
                                <div className="flex flex-col items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={handleEndOrDeclineCall}
                                        aria-label="Decline Call"
                                        className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer"
                                    >
                                        <PhoneOff className="w-7 h-7" />
                                    </button>
                                    <span className="text-xs text-slate-400">Decline</span>
                                </div>

                                <div className="flex flex-col items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={handleAcceptCall}
                                        aria-label="Accept Call"
                                        className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer animate-bounce"
                                    >
                                        <PhoneCall className="w-7 h-7" />
                                    </button>
                                    <span className="text-xs text-slate-300 font-bold">Accept</span>
                                </div>
                            </div>
                        )}

                        {/* 2. Outgoing Call Cancel Button */}
                        {callStatus === "ringing" && isCaller && (
                            <div className="flex flex-col items-center gap-3">
                                <button
                                    type="button"
                                    onClick={handleEndOrDeclineCall}
                                    aria-label="End Call"
                                    className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all cursor-pointer"
                                >
                                    <PhoneOff className="w-7 h-7" />
                                </button>
                                <span className="text-xs text-slate-400 font-medium">Cancel Call</span>
                            </div>
                        )}

                        {/* 3. Connected Call Controls */}
                        {callStatus === "connected" && (
                            <div className="flex items-center justify-center gap-6">
                                <button
                                    type="button"
                                    onClick={() => setMuted(!muted)}
                                    aria-label={muted ? "Unmute" : "Mute"}
                                    className={`w-12 h-12 rounded-full flex items-center justify-center transition-all cursor-pointer ${
                                        muted
                                            ? "bg-rose-500/20 text-rose-400 border border-rose-500/40"
                                            : "bg-slate-800 hover:bg-slate-700 text-slate-200"
                                    }`}
                                >
                                    {muted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                                </button>

                                <button
                                    type="button"
                                    onClick={handleEndOrDeclineCall}
                                    aria-label="Hang Up"
                                    className="w-16 h-16 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-xl hover:scale-105 active:scale-95 transition-all cursor-pointer"
                                >
                                    <PhoneOff className="w-7 h-7" />
                                </button>

                                <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-200 flex items-center justify-center">
                                    <Volume2 className="w-5 h-5 text-emerald-400" />
                                </div>
                            </div>
                        )}

                        {/* 4. Direct Cellular Phone Call Fallback Option */}
                        {peer.phone && (
                            <div className="pt-3 border-t border-slate-900 text-center">
                                <a
                                    href={`tel:${peer.phone}`}
                                    className="inline-flex items-center justify-center gap-2 text-xs font-semibold text-emerald-400 hover:text-emerald-300 py-1.5 px-3 rounded-xl hover:bg-slate-900 transition-colors"
                                    onClick={() => {
                                        ringtoneManager.stopAll();
                                    }}
                                >
                                    <Smartphone className="w-3.5 h-3.5" />
                                    <span>Call via Cellular Network ({peer.phone})</span>
                                </a>
                            </div>
                        )}
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
