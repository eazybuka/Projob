import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import {
    Call,
    CallControls,
    CallingState,
    ParticipantView,
    StreamCall,
    StreamTheme,
    StreamVideo,
    StreamVideoClient,
    useCall,
    useCallStateHooks,
    useParticipantViewContext,
    type StreamVideoParticipant,
    type VideoPlaceholderProps,
} from "@stream-io/video-react-sdk";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import "./consultation-call.css";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";
import { auth, db, functions } from "@/config/firebase";
import { Button } from "@/components/ui/button.tsx";
import { CALL_JOIN_EARLY_GRACE_MIN, CALL_TYPE, callIdFor, consultationCallWindow, watInstant } from "@easybuka/shared";

type CallMode = "audio" | "video";

/** hh:mm:ss (drops the hours segment under an hour). */
function fmtCountdown(totalSeconds: number) {
    const s = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    const pad = (n: number) => n.toString().padStart(2, "0");
    return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`;
}

/**
 * Camera-off avatar. Colours the tile by whether it's the local participant so
 * each person can pick themselves out of the call — self is teal, everyone else
 * is the brand mustard.
 */
function BrandVideoPlaceholder({ style }: VideoPlaceholderProps) {
    const { participant } = useParticipantViewContext();
    const isSelf = participant.isLocalParticipant;
    const label = (participant.name || participant.userId || "?").trim();
    const initials = label
        .split(/\s+/)
        .map((w) => w[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();
    return (
        <div style={style} className="easybuka-placeholder">
            <div className={`easybuka-avatar ${isSelf ? "is-self" : "is-remote"}`}>{initials}</div>
            <span className="easybuka-name">{isSelf ? "You" : label}</span>
        </div>
    );
}

/** Best-effort ms for a participant's join time (SDK exposes a protobuf Timestamp). */
function joinedAtMs(p: StreamVideoParticipant): number {
    const j = p.joinedAt as unknown as { seconds?: number | bigint; nanos?: number } | undefined;
    if (!j) return 0;
    return Number(j.seconds ?? 0) * 1000 + Math.floor(Number(j.nanos ?? 0) / 1e6);
}

/**
 * Full-bleed call layout. Keeps the local tile as-is and, for remote participants,
 * shows only the most recent session per account. That collapses "ghost" tiles —
 * stale sessions a reload / dropped connection leaves behind before Stream times
 * them out — while still always showing the expert (a different account in
 * production; in same-account testing the newest remote session is the live one).
 */
function CallGrid() {
    const { useParticipants } = useCallStateHooks();
    const participants = useParticipants();

    const visible = useMemo(() => {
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

    return (
        <div className="easybuka-grid" data-count={Math.min(visible.length, 4)}>
            {visible.map((p) => (
                <ParticipantView
                    key={p.sessionId}
                    participant={p}
                    VideoPlaceholder={BrandVideoPlaceholder}
                    className="easybuka-tile"
                />
            ))}
        </div>
    );
}

/**
 * The in-call surface. Must render inside <StreamCall> so the state hooks
 * resolve. Owns the booked-hours countdown (auto-ends the call at zero) and the
 * redirect back to the consultation details once the call is left.
 */
function CallStage({
    orderId,
    totalSeconds,
    expertName,
    callStartedAt,
}: {
    orderId: string;
    totalSeconds: number;
    expertName: string;
    callStartedAt: number;
}) {
    const navigate = useNavigate();
    const call = useCall();
    const { useCallCallingState } = useCallStateHooks();
    const callingState = useCallCallingState();

    // Anchor the countdown to the FIRST ever join for this order, persisted
    // server-side (getStreamVideoToken stamps it once and every later mint reads
    // the same value back). This used to anchor to Stream's own
    // `session.started_at`, but that resets whenever everyone leaves the call — a
    // rejoin would get a fresh full hour instead of the remaining time. Anchoring
    // here instead gives a fixed deadline from first join that survives leave/rejoin.
    const startedAtMs = callStartedAt;
    const computeRemaining = () => Math.max(0, totalSeconds - (Date.now() - startedAtMs) / 1000);

    const [remaining, setRemaining] = useState(totalSeconds);
    const redirected = useRef(false);

    // Once the call is left (hang up, or auto-end below), go to the details page.
    useEffect(() => {
        if (callingState === CallingState.LEFT && !redirected.current) {
            redirected.current = true;
            navigate(`/order/consultation/${orderId}`, { replace: true });
        }
    }, [callingState, navigate, orderId]);

    // Recompute the remaining time from the shared anchor every second. Reading
    // the wall clock each tick (rather than decrementing) is self-correcting, so
    // it never accumulates drift.
    useEffect(() => {
        if (callingState !== CallingState.JOINED) return;
        setRemaining(computeRemaining());
        const id = setInterval(() => setRemaining(computeRemaining()), 1000);
        return () => clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [callingState, startedAtMs, totalSeconds]);

    // The booked window is up — end the call (which triggers the redirect above).
    useEffect(() => {
        if (callingState === CallingState.JOINED && remaining <= 0) {
            toast("Your booked time is up.");
            call?.leave().catch(() => undefined);
        }
    }, [remaining, callingState, call]);

    const connecting = callingState !== CallingState.JOINED && callingState !== CallingState.LEFT;
    const warn = remaining <= 60;

    return (
        <div className="flex h-[100dvh] flex-col bg-black">
            <div className="flex items-center justify-between px-4 py-3 text-white">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => call?.leave().catch(() => undefined)}
                        aria-label="Leave call"
                        className="p-1 text-white/90"
                    >
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                    <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{expertName}</p>
                        <p className="truncate text-xs text-white/60">
                            {connecting ? "Connecting…" : "Connected"}
                        </p>
                    </div>
                </div>
                <span
                    className={`rounded-full px-3 py-1 text-sm font-semibold tabular-nums ${
                        warn ? "bg-red-500 text-white" : "bg-[#FFDB58] text-[#1F2937]"
                    }`}
                    aria-label="Time remaining"
                >
                    {fmtCountdown(remaining)}
                </span>
            </div>

            <div className="relative flex-1 overflow-hidden">
                <CallGrid />
            </div>

            <div className="flex justify-center pb-4">
                <CallControls />
            </div>
        </div>
    );
}

/**
 * Full-screen Stream Video call for a booked consultation. Reached from the
 * consultation order page with `?orderId=…&mode=audio|video`. Mints a token via
 * the `getStreamVideoToken` callable (secret stays server-side), joins the
 * shared call `consult-{requestId}`, and caps the call to the order's hours.
 */
function ConsultationCallPage() {
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const orderId = params.get("orderId") || "";
    const mode: CallMode = params.get("mode") === "audio" ? "audio" : "video";

    const [client, setClient] = useState<StreamVideoClient | null>(null);
    const [call, setCall] = useState<Call | null>(null);
    const [expertName, setExpertName] = useState("Expert");
    const [totalSeconds, setTotalSeconds] = useState(3600);
    const [callStartedAt, setCallStartedAt] = useState<number | null>(null);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        let cancelled = false;
        let localCall: Call | undefined;
        let localClient: StreamVideoClient | undefined;

        (async () => {
            if (!orderId) {
                setError("This call is missing its consultation.");
                return;
            }
            const uid = auth.currentUser?.uid;
            if (!uid) {
                setError("Please sign in to start the call.");
                return;
            }
            try {
                const snap = await getDoc(doc(db, "orders", orderId));
                if (!snap.exists()) {
                    setError("We couldn't find this consultation.");
                    return;
                }
                const o = snap.data();
                const requestId: string = o.requestId;
                const hours = Number(o.hours) > 0 ? Number(o.hours) : 1;

                // Booked-date gating: mirrors the hard gate in getStreamVideoToken so a
                // stale/early attempt fails locally with a friendly message instead of
                // round-tripping to mint a token that will be rejected anyway.
                const callWindow = consultationCallWindow(o.preferredDate, o.preferredTime, hours);
                if (callWindow) {
                    const now = Date.now();
                    if (now < callWindow.startMs) {
                        const start = watInstant(o.preferredDate || "", o.preferredTime || "");
                        setError(
                            `This consultation is booked for ${
                                start
                                    ? start.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })
                                    : o.preferredDate
                            }. You can join up to ${CALL_JOIN_EARLY_GRACE_MIN} minutes early.`
                        );
                        return;
                    }
                    if (now > callWindow.endMs) {
                        setError("This consultation's booked time has passed.");
                        return;
                    }
                }

                if (!cancelled) {
                    setExpertName(o.expertName || "Expert");
                    setTotalSeconds(hours * 3600);
                }

                const getToken = httpsCallable<
                    { orderId: string },
                    { apiKey?: string; token?: string; userId?: string; callStartedAt?: number }
                >(functions, "getStreamVideoToken");
                const res = await getToken({ orderId });
                const { apiKey, token, userId, callStartedAt: mintedAt } = res.data || {};
                if (!apiKey || !token || !userId || !mintedAt) {
                    throw new Error("Video calling isn't available yet.");
                }

                const streamClient = StreamVideoClient.getOrCreateInstance({
                    apiKey,
                    user: { id: userId, name: o.userName || auth.currentUser?.displayName || "You" },
                    token,
                });
                localClient = streamClient;

                const streamCall = streamClient.call(CALL_TYPE, callIdFor(requestId));
                localCall = streamCall;
                await streamCall.join({ create: true });
                if (mode === "audio") await streamCall.camera.disable().catch(() => undefined);

                if (cancelled) return;
                setClient(streamClient);
                setCall(streamCall);
                setCallStartedAt(mintedAt);

                // Best-effort: ring the expert so they know to join. Never blocks the
                // client's own call setup on this.
                const notifyPeer = httpsCallable(functions, "notifyConsultationCallPeer");
                notifyPeer({ orderId, mode }).catch((e) =>
                    console.warn("notifyConsultationCallPeer failed:", e)
                );
            } catch (e) {
                console.error("Failed to start Stream call:", e);
                if (cancelled) return;
                const msg = e instanceof Error ? e.message : "";
                if (
                    msg.startsWith("This consultation is booked for") ||
                    msg === "This consultation's booked time has passed."
                ) {
                    // Same wording as the server-side gate in getStreamVideoToken, whether
                    // this was caught locally or the call got there and was rejected.
                    setError(msg);
                } else {
                    toast.error(msg || "Couldn't start the call. Please try again.");
                    navigate(`/order/consultation/${orderId}`, { replace: true });
                }
            }
        })();

        return () => {
            cancelled = true;
            localCall?.leave().catch(() => undefined);
            localClient?.disconnectUser().catch(() => undefined);
        };
    }, [orderId, mode, navigate]);

    if (error) {
        return (
            <div className="flex h-[70vh] flex-col items-center justify-center gap-3 text-center">
                <p className="text-lg font-semibold">Call unavailable</p>
                <p className="max-w-sm text-sm text-gray-500">{error}</p>
                <Button className="bg-[#FFDB58] text-[#1F2937]" onClick={() => navigate(-1)}>
                    Go back
                </Button>
            </div>
        );
    }

    if (!client || !call || callStartedAt == null) {
        return (
            <div className="flex h-[100dvh] flex-col items-center justify-center gap-3 bg-black text-center">
                <div className="h-10 w-10 animate-spin rounded-full border-2 border-[#FFDB58] border-t-transparent" />
                <p className="text-sm text-white/70">Connecting to {expertName}…</p>
            </div>
        );
    }

    return (
        <StreamVideo client={client}>
            <StreamCall call={call}>
                <StreamTheme className="easybuka-call">
                    <CallStage
                        orderId={orderId}
                        totalSeconds={totalSeconds}
                        expertName={expertName}
                        callStartedAt={callStartedAt}
                    />
                </StreamTheme>
            </StreamCall>
        </StreamVideo>
    );
}

export default ConsultationCallPage;
