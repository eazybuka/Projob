import { Phone, PhoneOff, Video } from "lucide-react";

export interface IncomingConsultationInfo {
    orderId: string;
    callerId: string;
    callerName: string;
    callerPhoto?: string;
    callerRole: "provider" | "customer";
    mode: "audio" | "video";
}

interface IncomingConsultationModalProps {
    call: IncomingConsultationInfo;
    onAccept: () => void;
    onDecline: () => void;
}

export function IncomingConsultationModal({
    call,
    onAccept,
    onDecline,
}: IncomingConsultationModalProps) {
    const isVideo = call.mode === "video";
    const initials = (call.callerName || "Expert")
        .split(/\s+/)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();

    return (
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-xl animate-in fade-in duration-300">
            {/* Subtle background ambient glow */}
            <div className="absolute w-72 h-72 rounded-full bg-[#FFDB58]/10 blur-3xl pointer-events-none" />

            <div className="relative w-full max-w-sm rounded-3xl bg-neutral-900/90 border border-white/10 p-8 shadow-2xl flex flex-col items-center text-center text-white backdrop-blur-2xl">
                {/* Caller Avatar with Animated Radar Rings */}
                <div className="relative flex items-center justify-center my-6">
                    <span className="absolute w-28 h-28 rounded-full bg-[#FFDB58]/20 animate-ping duration-1000" />
                    <span className="absolute w-24 h-24 rounded-full bg-[#FFDB58]/30 animate-pulse" />

                    <div className="relative w-20 h-20 rounded-full bg-gradient-to-tr from-[#FFDB58] to-[#F59E0B] text-neutral-900 font-bold text-2xl flex items-center justify-center shadow-lg shadow-[#FFDB58]/20 overflow-hidden border-2 border-white/20">
                        {call.callerPhoto ? (
                            <img
                                src={call.callerPhoto}
                                alt={call.callerName}
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            <span>{initials}</span>
                        )}
                    </div>
                </div>

                {/* Caller Information */}
                <div className="space-y-1.5 mb-8">
                    <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 border border-white/10 text-xs font-medium text-[#FFDB58]">
                        {isVideo ? (
                            <Video className="w-3.5 h-3.5" />
                        ) : (
                            <Phone className="w-3.5 h-3.5" />
                        )}
                        <span>Incoming {isVideo ? "Video" : "Voice"} Consultation</span>
                    </div>

                    <h3 className="text-xl font-semibold text-white tracking-tight truncate max-w-[260px] mx-auto">
                        {call.callerName}
                    </h3>
                    <p className="text-xs text-neutral-400">
                        Ringing... Tap accept to enter call room
                    </p>
                </div>

                {/* Call Controls: Decline and Accept */}
                <div className="flex items-center justify-center gap-8 w-full">
                    {/* Decline Button */}
                    <div className="flex flex-col items-center gap-2">
                        <button
                            type="button"
                            onClick={onDecline}
                            aria-label="Decline call"
                            className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-lg shadow-red-600/30 transition-transform hover:scale-105 active:scale-95 cursor-pointer"
                        >
                            <PhoneOff className="w-6 h-6" />
                        </button>
                        <span className="text-xs text-neutral-400 font-medium">Decline</span>
                    </div>

                    {/* Accept Button */}
                    <div className="flex flex-col items-center gap-2">
                        <button
                            type="button"
                            onClick={onAccept}
                            aria-label="Accept and join call"
                            className="w-16 h-16 rounded-full bg-emerald-500 hover:bg-emerald-400 text-white flex items-center justify-center shadow-xl shadow-emerald-500/40 transition-transform hover:scale-105 active:scale-95 animate-bounce cursor-pointer"
                        >
                            <Phone className="w-7 h-7" />
                        </button>
                        <span className="text-xs text-emerald-400 font-semibold">Join Call</span>
                    </div>
                </div>
            </div>
        </div>
    );
}
