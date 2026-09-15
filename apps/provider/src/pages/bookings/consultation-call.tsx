import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { toast } from "sonner";
import {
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
    type Call,
    type StreamVideoParticipant,
    type VideoPlaceholderProps,
} from "@stream-io/video-react-sdk";
import "@stream-io/video-react-sdk/dist/css/styles.css";
import "./consultation-call.css";
import { ArrowLeft } from "lucide-react";
import { auth, db, functions } from "@/config/firebase";
import { Button } from "@/components/ui/button";
import { CALL_TYPE, callIdFor } from "@easybuka/shared";

// In-app consultation call, powered by Stream Video. This is the expert side; the
// user app joins the same call by id, so the id scheme must stay identical across
// both apps: call type "default", id `consult-<requestId>`. CALL_TYPE + callIdFor
// come from @easybuka/shared so this app and the user app can never disagree.
//
// The call is bootstrapped from a paid consultation order (?orderId=...). We mint a
// Stream user token from a Cloud Function (never the API secret on the client), then
// join. The call is capped to the order's booked hours — CallStage counts it down and
// auto-ends, landing back on the order's details page. mode=audio joins camera-off.

type TokenResponse = { apiKey: string; token: string; userId: string };

// The handful of order fields the call bootstrap needs.
type OrderDoc = {
    requestId?: string;
    hours?: number;
    userName?: string;
    expertName?: string;
    providerName?: string;
};

type CallMeta = { totalSeconds: number; peerName: string };

/** hh:mm:ss (drops the hours segment under an hour). */
function fmtCountdown(totalSeconds: number): string {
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
 * is the brand mustard. Mirrors the user app so both sides read identically.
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
 * Full-bleed call layout (replaces SpeakerLayout). Keeps the local tile as-is and,
 * for remote participants, shows only the most recent session per account. That
 * collapses "ghost" tiles — stale sessions a reload / dropped connection leaves
 * behind before Stream times them out — while still always showing the client.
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

function ConsultationCallPage() {
    const [searchParams] = useSearchParams();
    const navigate = useNavigate();
    const orderId = searchParams.get("orderId");
    const mode = searchParams.get("mode") === "audio" ? "audio" : "video";

    const [client, setClient] = useState<StreamVideoClient | null>(null);
    const [call, setCall] = useState<Call | null>(null);
    const [meta, setMeta] = useState<CallMeta | null>(null);
    const [error, setError] = useState<string | null>(null);

    // Build the Stream client + join once the order and token are loaded. React 19
    // StrictMode double-invokes this effect in dev: we use a `cancelled` flag plus a
    // `teardown` registered before the join, so a run that's aborted mid-flight (or
    // finishes after unmount) always calls call.leave() + client.disconnectUser()
    // instead of leaking a live client / ghost participant.
    useEffect(() => {
        if (!orderId) {
            setError("Open a call from a consultation booking.");
            return;
        }

        let cancelled = false;
        let teardown: (() => void) | null = null;

        (async () => {
            try {
                // One-shot read of the order — this is a session bootstrap, not a live view.
                const snap = await getDoc(doc(db, "orders", orderId));
                if (!snap.exists()) throw new Error("not-found");
                const order = snap.data() as OrderDoc;

                const requestId: string | undefined = order.requestId;
                if (!requestId) throw new Error("not-found");

                const hours = Number(order.hours) > 0 ? Number(order.hours) : 1;
                const peerName: string = order.userName || "Client";

                // Mint a Stream token for this expert. The callable also gates issuance
                // to the order's participants, so a non-owner can't join.
                const getToken = httpsCallable<{ orderId: string }, TokenResponse>(
                    functions,
                    "getStreamVideoToken"
                );
                const { data } = await getToken({ orderId });
                if (cancelled) return;

                const displayName =
                    auth.currentUser?.displayName || order.expertName || order.providerName || "Expert";

                const localClient = new StreamVideoClient({
                    apiKey: data.apiKey,
                    user: { id: data.userId, name: displayName },
                    token: data.token,
                });
                const localCall = localClient.call(CALL_TYPE, callIdFor(requestId));
                // Register teardown before awaiting join so a cancel during/after the
                // join still tears the client down (leave, then disconnect).
                teardown = () => {
                    localCall.leave().catch(() => {});
                    localClient.disconnectUser().catch(() => {});
                };

                await localCall.join({ create: true });
                if (mode === "audio") await localCall.camera.disable();
                if (cancelled) {
                    teardown();
                    return;
                }

                setClient(localClient);
                setCall(localCall);
                setMeta({ totalSeconds: hours * 3600, peerName });
            } catch (e) {
                console.error("❌ consultation call setup failed:", e);
                if (cancelled) return;
                if (e instanceof Error && e.message === "not-found") {
                    setError("This consultation could not be found.");
                } else {
                    toast.error("Video calling isn't available yet.");
                    navigate(`/bookings/consultations/${orderId}`, { replace: true });
                }
            }
        })();

        return () => {
            cancelled = true;
            teardown?.();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [orderId]);

    if (error) {
        return (
            <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-4 bg-black text-white">
                <p className="text-sm text-gray-300">{error}</p>
                <Button onClick={() => navigate(-1)} className="bg-[#FFDB58] text-gray-900">
                    Go back
                </Button>
            </div>
        );
    }

    if (!client || !call || !meta) {
        return (
            <div className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-black text-white">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[#FFDB58]" />
                <p className="text-sm text-gray-300">Connecting…</p>
            </div>
        );
    }

    return (
        <div className="fixed inset-0 z-50">
            <StreamVideo client={client}>
                <StreamCall call={call}>
                    <StreamTheme className="easybuka-call">
                        <CallStage orderId={orderId!} totalSeconds={meta.totalSeconds} peerName={meta.peerName} />
                    </StreamTheme>
                </StreamCall>
            </StreamVideo>
        </div>
    );
}

// Lives inside <StreamCall> so the call-state hooks resolve. Owns the redirect-on-end
// and the booked-time countdown.
function CallStage({
    orderId,
    totalSeconds,
    peerName,
}: {
    orderId: string;
    totalSeconds: number;
    peerName: string;
}) {
    const navigate = useNavigate();
    const call = useCall();
    const { useCallCallingState, useCallSession } = useCallStateHooks();
    const callingState = useCallCallingState();
    const session = useCallSession();

    // Anchor the countdown to the shared session start so both apps agree.
    // `session.started_at` is identical for every participant, so subtracting it
    // from the local clock keeps this app in sync with the user app (to within NTP
    // skew) instead of each side counting from its own join moment.
    const startedAtMs = session?.started_at ? new Date(session.started_at).getTime() : null;
    const computeRemaining = () =>
        startedAtMs == null
            ? totalSeconds
            : Math.max(0, totalSeconds - (Date.now() - startedAtMs) / 1000);

    const [remaining, setRemaining] = useState(totalSeconds);
    const redirected = useRef(false);

    // When the call ends (hang up, auto-end, or the other side closing it), send the
    // expert back to the consultation's details page.
    useEffect(() => {
        if (callingState === CallingState.LEFT && !redirected.current) {
            redirected.current = true;
            navigate(`/bookings/consultations/${orderId}`, { replace: true });
        }
    }, [callingState, navigate, orderId]);

    // Recompute the remaining time from the shared anchor every second. Reading the
    // wall clock each tick (rather than decrementing) is self-correcting, so it never
    // accumulates drift.
    useEffect(() => {
        if (callingState !== CallingState.JOINED) return;
        setRemaining(computeRemaining());
        const id = window.setInterval(() => setRemaining(computeRemaining()), 1000);
        return () => window.clearInterval(id);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [callingState, startedAtMs, totalSeconds]);

    // The booked window is up — end the call (which triggers the redirect above).
    useEffect(() => {
        if (callingState === CallingState.JOINED && remaining <= 0) {
            toast("Your booked time is up");
            call?.leave().catch(() => {});
        }
    }, [remaining, callingState, call]);

    const connecting = callingState !== CallingState.JOINED && callingState !== CallingState.LEFT;
    const warn = remaining <= 60;

    return (
        <div className="flex h-[100dvh] flex-col bg-black">
            <div className="flex items-center justify-between px-4 py-3 text-white">
                <div className="flex items-center gap-3">
                    <button
                        onClick={() => call?.leave().catch(() => {})}
                        aria-label="Leave call"
                        className="p-1 text-white/90"
                    >
                        <ArrowLeft className="h-5 w-5" />
                    </button>
                    <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">{peerName}</p>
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

export default ConsultationCallPage;
