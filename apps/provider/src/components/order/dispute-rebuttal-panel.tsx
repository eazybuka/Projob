import { useState } from "react";
import { Timestamp } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { toast } from "sonner";
import { z } from "zod";
import { imageFilesError } from "@/lib/validation";

const rebuttalSchema = z
    .string()
    .trim()
    .min(15, "Describe what happened (at least 15 characters)")
    .max(2000, "Keep your response under 2,000 characters");
import { auth, functions, storage } from "@/config/firebase";
import { Button } from "@/components/ui/button.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { ImagePlus, ShieldAlert, X } from "lucide-react";

const REBUTTAL_WINDOW_MS = 48 * 60 * 60 * 1000;
const MAX_EVIDENCE_FILES = 6;

interface DisputeRebuttalPanelProps {
    orderId: string;
    disputedAt?: Timestamp | null;
    disputeRebuttal?: {
        text: string;
        evidenceUrls: string[];
        submittedAt?: Timestamp;
    } | null;
}

export function DisputeRebuttalPanel({ orderId, disputedAt, disputeRebuttal }: DisputeRebuttalPanelProps) {
    const [text, setText] = useState("");
    const [files, setFiles] = useState<File[]>([]);
    const [submitting, setSubmitting] = useState(false);

    if (disputeRebuttal) {
        return (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-2xs">
                <p className="text-xs font-bold text-slate-900 uppercase tracking-wider mb-1.5">Your Response</p>
                <p className="text-sm text-slate-800 leading-relaxed">{disputeRebuttal.text}</p>
                {disputeRebuttal.evidenceUrls?.length > 0 && (
                    <div className="flex flex-wrap gap-2 mt-3">
                        {disputeRebuttal.evidenceUrls.map((url) => (
                            <a key={url} href={url} target="_blank" rel="noopener noreferrer" className="block w-16 h-16 rounded-lg overflow-hidden border border-slate-200 shrink-0">
                                <img src={url} alt="Evidence" className="w-full h-full object-cover" />
                            </a>
                        ))}
                    </div>
                )}
                <p className="text-[11px] text-slate-400 mt-2">Sent to the admin — no further action needed.</p>
            </div>
        );
    }

    const disputedAtMs = disputedAt?.toMillis?.();
    const windowClosed = typeof disputedAtMs === "number" && Date.now() - disputedAtMs > REBUTTAL_WINDOW_MS;
    const deadlineLabel = typeof disputedAtMs === "number"
        ? new Date(disputedAtMs + REBUTTAL_WINDOW_MS).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })
        : null;

    if (windowClosed) {
        return (
            <div className="mt-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600 flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-slate-500" />
                <span>The 48-hour response window for this dispute has closed. The admin will resolve it without your input.</span>
            </div>
        );
    }

    const handleFilesSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
        const picked = Array.from(e.target.files || []);
        const fileError = imageFilesError(picked);
        if (fileError) {
            toast.error(fileError);
            e.target.value = "";
            return;
        }
        setFiles((prev) => [...prev, ...picked].slice(0, MAX_EVIDENCE_FILES));
        e.target.value = "";
    };

    const removeFile = (index: number) => {
        setFiles((prev) => prev.filter((_, i) => i !== index));
    };

    const handleSubmit = async () => {
        const parsedText = rebuttalSchema.safeParse(text);
        if (!parsedText.success) {
            toast.error(parsedText.error.issues[0].message);
            return;
        }
        try {
            setSubmitting(true);
            const uid = auth.currentUser?.uid || "unknown";
            const evidenceUrls: string[] = [];
            for (const file of files) {
                const path = `disputeEvidence/${orderId}/${uid}/${Date.now()}_${file.name}`;
                const storageRef = ref(storage, path);
                const snapshot = await uploadBytes(storageRef, file, { contentType: file.type });
                evidenceUrls.push(await getDownloadURL(snapshot.ref));
            }

            const submitDisputeRebuttal = httpsCallable(functions, "submitDisputeRebuttal");
            await submitDisputeRebuttal({ orderId, rebuttalText: text.trim(), evidenceUrls });
            toast.success("Your response was sent to the admin.");
        } catch (err: unknown) {
            const message = err instanceof Error ? err.message : "";
            console.error("Failed to submit dispute rebuttal:", message);
            toast.error(message || "Couldn't submit your response. Please try again.");
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="mt-4 rounded-2xl border border-rose-200 bg-white p-4 shadow-2xs">
            <p className="text-xs font-bold text-rose-950 uppercase tracking-wider mb-1">Respond to this dispute</p>
            <p className="text-[11px] text-slate-500 mb-3">
                {deadlineLabel ? `Your response is due by ${deadlineLabel}.` : "Tell the admin your side before they review this case."}
            </p>
            <Textarea
                placeholder="Explain what happened, from your side…"
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                className="rounded-xl bg-white"
                disabled={submitting}
            />
            {files.length > 0 && (
                <div className="flex flex-wrap gap-2 mt-2.5">
                    {files.map((file, i) => (
                        <div key={`${file.name}-${i}`} className="relative w-14 h-14 rounded-lg overflow-hidden border border-slate-200 shrink-0">
                            <img src={URL.createObjectURL(file)} alt={file.name} className="w-full h-full object-cover" />
                            <button
                                type="button"
                                onClick={() => removeFile(i)}
                                className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-black/60 text-white flex items-center justify-center"
                            >
                                <X className="w-2.5 h-2.5" />
                            </button>
                        </div>
                    ))}
                </div>
            )}
            <div className="flex items-center justify-between mt-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-600 hover:text-slate-900 cursor-pointer">
                    <ImagePlus className="w-4 h-4" />
                    Add photo evidence
                    <input type="file" accept="image/*" multiple className="hidden" onChange={handleFilesSelected} disabled={submitting || files.length >= MAX_EVIDENCE_FILES} />
                </label>
                <Button
                    onClick={handleSubmit}
                    disabled={submitting || !text.trim()}
                    className="rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs h-9 px-4"
                >
                    {submitting ? "Submitting…" : "Submit response"}
                </Button>
            </div>
        </div>
    );
}
