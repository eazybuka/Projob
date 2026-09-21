import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from "react";
import { collection, query, where, onSnapshot } from "firebase/firestore";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { ringtoneManager } from "@/lib/audio-ringtone";
import { OrderCallModal, type CallPeer } from "@/components/order/order-call-modal";

interface ActiveCallData {
    orderId: string;
    callerId: string;
    callerName: string;
    callerPhoto?: string;
    callerPhone?: string;
    callerRole: "provider" | "customer";
    receiverId: string;
    receiverName: string;
    receiverPhone?: string;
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
    const [modalOpen, setModalOpen] = useState(false);
    const [isInitiator, setIsInitiator] = useState(false);
    const [activeOrderId, setActiveOrderId] = useState<string>("");
    const [activePeer, setActivePeer] = useState<CallPeer | null>(null);

    const isInitiatorRef = useRef(false);
    const activeOrderIdRef = useRef<string>("");

    // 1. App-level Real-time incoming call listener for logged-in provider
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

                    // If this exact tab already initiated this call, do not overwrite initiator state
                    if (isInitiatorRef.current && activeOrderIdRef.current === data.orderId) {
                        return;
                    }

                    // In the provider app, if callerRole is 'customer' or callerId is not myUid, this is an incoming call
                    if (data.callerRole === "customer" || data.callerId !== user.uid) {
                        isInitiatorRef.current = false;
                        setIsInitiator(false);
                        setActiveOrderId(data.orderId);
                        activeOrderIdRef.current = data.orderId;
                        setActivePeer({
                            id: data.callerId,
                            name: data.callerName || "Customer",
                            phone: data.callerPhone || "",
                            photo: data.callerPhoto || "",
                            role: "customer",
                        });
                        setModalOpen(true);
                    }
                } else if (!isInitiatorRef.current && modalOpen) {
                    // Document was deleted or status changed to ended by caller
                    ringtoneManager.stopAll();
                    setModalOpen(false);
                    activeOrderIdRef.current = "";
                    setActiveOrderId("");
                    setActivePeer(null);
                }
            },
            (err) => {
                console.warn("Global provider activeCalls listener error:", err);
            }
        );

        return () => unsub();
    }, [user?.uid, modalOpen]);

    // 2. Start call initiator trigger
    const startCall = useCallback(
        ({ orderId, peer }: { orderId: string; peer: CallPeer }) => {
            isInitiatorRef.current = true;
            setIsInitiator(true);
            activeOrderIdRef.current = orderId;
            setActiveOrderId(orderId);
            setActivePeer(peer);
            setModalOpen(true);
        },
        []
    );

    const handleModalOpenChange = useCallback((open: boolean) => {
        setModalOpen(open);
        if (!open) {
            ringtoneManager.stopAll();
            isInitiatorRef.current = false;
            setIsInitiator(false);
            activeOrderIdRef.current = "";
            setActiveOrderId("");
            setActivePeer(null);
        }
    }, []);

    const currentUserData = {
        uid: user?.uid || "provider",
        displayName: user?.displayName || "Specialist",
        photoURL: user?.photoURL || "",
    };

    return (
        <CallContext.Provider
            value={{
                startCall,
                isCallActive: modalOpen,
                activeOrderId: activeOrderId || null,
            }}
        >
            {children}

            {modalOpen && activeOrderId && activePeer && (
                <OrderCallModal
                    orderId={activeOrderId}
                    currentUser={currentUserData}
                    peer={activePeer}
                    open={modalOpen}
                    onOpenChange={handleModalOpenChange}
                    isInitiator={isInitiator}
                />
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
