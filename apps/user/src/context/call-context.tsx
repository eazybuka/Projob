import React, { createContext, useContext, useEffect, useState, useRef, useCallback, lazy, Suspense } from "react";
import { collection, query, where, onSnapshot, doc, updateDoc } from "firebase/firestore";
import { useNavigate } from "react-router-dom";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { ringtoneManager } from "@/lib/audio-ringtone";
import type { CallPeer } from "@/components/call/service-call-screen";
// The call screen pulls in the Stream Video SDK (~280 kB): load it when a call starts, not for
// every visitor (PERF-02).
const ServiceCallScreen = lazy(() => import("@/components/call/service-call-screen").then((m) => ({ default: m.ServiceCallScreen })));
import { IncomingConsultationModal, type IncomingConsultationInfo } from "@/components/call/incoming-consultation-modal";

interface ActiveCallData {
    orderId: string;
    callType?: "service" | "consultation";
    callerId: string;
    callerName: string;
    callerPhoto?: string;
    callerPhone?: string;
    callerRole: "provider" | "customer";
    receiverId: string;
    receiverName: string;
    receiverPhone?: string;
    mode?: "audio" | "video";
    status: "ringing" | "connected" | "ended";
}

interface CallContextType {
    startCall: (params: { orderId: string; peer: CallPeer }) => void;
    isCallActive: boolean;
    activeOrderId: string | null;
}

const CallContext = createContext<CallContextType | undefined>(undefined);

export function CallProvider({ children }: { children: React.ReactNode }) {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [callActive, setCallActive] = useState(false);
    const [isInitiator, setIsInitiator] = useState(false);
    const [activeOrderId, setActiveOrderId] = useState<string>("");
    const [activePeer, setActivePeer] = useState<CallPeer | null>(null);
    const [incomingConsultation, setIncomingConsultation] = useState<IncomingConsultationInfo | null>(null);

    const isInitiatorRef = useRef(false);
    const activeOrderIdRef = useRef<string>("");

    // 1. App-level Real-time incoming call listener for logged-in user
    useEffect(() => {
        if (!user?.uid) return;
        if (typeof window !== "undefined" && (window as any).__VITEST__) return;

        const q = query(
            collection(db, "activeCalls"),
            where("receiverId", "==", user.uid)
        );

        const unsub = onSnapshot(
            q,
            (snapshot) => {
                const ringingOrConnectedDoc = snapshot.docs.find((d) => {
                    const data = d.data() as ActiveCallData;
                    return data.status === "ringing" || data.status === "connected";
                });

                if (ringingOrConnectedDoc) {
                    const data = ringingOrConnectedDoc.data() as ActiveCallData;

                    // If this is a consultation call
                    if (data.callType === "consultation") {
                        const isOnCallPage = typeof window !== "undefined" && window.location.pathname.includes("consultation-call");
                        if (data.status === "ringing" && data.callerId !== user.uid && !isOnCallPage) {
                            setIncomingConsultation({
                                orderId: data.orderId,
                                callerId: data.callerId,
                                callerName: data.callerName || "Service Specialist",
                                callerPhoto: data.callerPhoto,
                                callerRole: data.callerRole,
                                mode: data.mode === "audio" ? "audio" : "video",
                            });
                            ringtoneManager.playIncomingRingtone();
                        } else if (data.status === "connected" || data.status === "ended" || isOnCallPage) {
                            ringtoneManager.stopAll();
                            setIncomingConsultation(null);
                        }
                        return;
                    }

                    // If this exact tab already initiated this call, do not overwrite initiator state
                    if (isInitiatorRef.current && activeOrderIdRef.current === data.orderId) {
                        return;
                    }

                    // In the customer app, if callerRole is 'provider' or callerId is not myUid, this is an incoming call
                    if (data.callerRole === "provider" || data.callerId !== user.uid) {
                        isInitiatorRef.current = false;
                        setIsInitiator(false);
                        setActiveOrderId(data.orderId);
                        activeOrderIdRef.current = data.orderId;
                        setActivePeer({
                            id: data.callerId,
                            name: data.callerName || "Service Specialist",
                            phone: data.callerPhone || "",
                            photo: data.callerPhoto || "",
                            role: "provider",
                        });
                        setCallActive(true);
                    }
                } else {
                    if (incomingConsultation) {
                        ringtoneManager.stopAll();
                        setIncomingConsultation(null);
                    }
                    if (!isInitiatorRef.current && callActive) {
                        // Document was deleted or status changed to ended by caller
                        ringtoneManager.stopAll();
                        setCallActive(false);
                        activeOrderIdRef.current = "";
                        setActiveOrderId("");
                        setActivePeer(null);
                    }
                }
            },
            (err) => {
                console.warn("Global user activeCalls listener error:", err);
            }
        );

        return () => unsub();
    }, [user?.uid, callActive, incomingConsultation]);

    // 2. Start call initiator trigger
    const startCall = useCallback(
        ({ orderId, peer }: { orderId: string; peer: CallPeer }) => {
            isInitiatorRef.current = true;
            setIsInitiator(true);
            activeOrderIdRef.current = orderId;
            setActiveOrderId(orderId);
            setActivePeer(peer);
            setCallActive(true);
        },
        []
    );

    const handleCallClose = useCallback(() => {
        ringtoneManager.stopAll();
        isInitiatorRef.current = false;
        setIsInitiator(false);
        activeOrderIdRef.current = "";
        setActiveOrderId("");
        setActivePeer(null);
        setCallActive(false);
    }, []);

    const handleAcceptConsultation = useCallback(() => {
        ringtoneManager.stopAll();
        if (!incomingConsultation) return;
        const { orderId, mode } = incomingConsultation;
        updateDoc(doc(db, "activeCalls", orderId), { status: "connected" }).catch(() => {});
        setIncomingConsultation(null);
        navigate(`/field-experts/consultation-call?orderId=${orderId}&mode=${mode}`);
    }, [incomingConsultation, navigate]);

    const handleDeclineConsultation = useCallback(() => {
        ringtoneManager.stopAll();
        if (!incomingConsultation) return;
        const { orderId } = incomingConsultation;
        updateDoc(doc(db, "activeCalls", orderId), { status: "ended" }).catch(() => {});
        setIncomingConsultation(null);
    }, [incomingConsultation]);

    const currentUserData = {
        uid: user?.uid || "customer",
        displayName: user?.displayName || "Customer",
        photoURL: user?.photoURL || "",
    };

    return (
        <CallContext.Provider
            value={{
                startCall,
                isCallActive: callActive,
                activeOrderId: activeOrderId || null,
            }}
        >
            {children}

            {incomingConsultation && (
                <IncomingConsultationModal
                    call={incomingConsultation}
                    onAccept={handleAcceptConsultation}
                    onDecline={handleDeclineConsultation}
                />
            )}

            {callActive && activeOrderId && activePeer && (
                <Suspense fallback={null}>
                <ServiceCallScreen
                    orderId={activeOrderId}
                    currentUser={currentUserData}
                    peer={activePeer}
                    isInitiator={isInitiator}
                    onClose={handleCallClose}
                />
                </Suspense>
            )}
        </CallContext.Provider>
    );
}

export function useCall(): CallContextType {
    const context = useContext(CallContext);
    if (!context) {
        return {
            startCall: () => {},
            isCallActive: false,
            activeOrderId: null,
        };
    }
    return context;
}

