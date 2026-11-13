import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { ExternalLink, Image as ImageIcon, Upload, X } from "lucide-react";
import { NIGERIAN_STATES } from "@easybuka/shared";
import { Button } from "@/components/ui/button.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { fieldErrors, imageFile } from "@/lib/validation";
import {
    PUBLIC_BIO_MAX,
    PUBLIC_PLACE_MAX,
    publicProfileSchema,
    publicProfileUrl,
    publicProfileValuesFrom,
    removeCoverImage,
    savePublicProfile,
    uploadCoverImage,
    type PublicProfileValues,
} from "@/lib/public-profile";

interface PublicProfileCardProps {
    uid: string;
    saved: {
        publicBio?: string;
        publicCity?: string;
        publicState?: string;
        coverImage?: string | null;
    } | null;
}

const NO_STATE = "none";

/**
 * Settings → Profile: what buyers see on the provider's public profile
 * (bio, cover photo, city and state). Saved on users/{uid}; the server
 * copies it to the public record.
 */
export function PublicProfileCard({ uid, saved }: PublicProfileCardProps) {
    const savedValues = publicProfileValuesFrom(saved);
    const [values, setValues] = useState<PublicProfileValues>(savedValues);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [saving, setSaving] = useState(false);
    const [coverBusy, setCoverBusy] = useState(false);
    const cover = saved?.coverImage || null;

    // Re-seed when the saved profile changes (e.g. after saving elsewhere).
    useEffect(() => {
        setValues(publicProfileValuesFrom(saved));
    }, [saved?.publicBio, saved?.publicCity, saved?.publicState]); // eslint-disable-line react-hooks/exhaustive-deps

    const dirty =
        values.publicBio.trim() !== savedValues.publicBio.trim() ||
        values.publicCity.trim() !== savedValues.publicCity.trim() ||
        values.publicState !== savedValues.publicState;

    const set = (key: keyof PublicProfileValues) => (value: string) => setValues((v) => ({ ...v, [key]: value }));

    const handleSave = async (e: React.FormEvent) => {
        e.preventDefault();
        const parsed = publicProfileSchema.safeParse(values);
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check your public profile");
            return;
        }
        setErrors({});
        setSaving(true);
        try {
            await savePublicProfile(uid, parsed.data);
            toast.success("Public profile saved");
        } catch (err) {
            console.error("Error saving public profile:", err);
            toast.error("Couldn't save your public profile. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    const handleCover = async (file: File) => {
        const parsed = imageFile.safeParse(file);
        if (!parsed.success) {
            toast.error(parsed.error.issues[0].message);
            return;
        }
        setCoverBusy(true);
        try {
            await uploadCoverImage(uid, file);
            toast.success("Cover photo updated");
        } catch (err) {
            console.error("Error uploading cover photo:", err);
            toast.error("Couldn't upload the cover photo. Please try again.");
        } finally {
            setCoverBusy(false);
        }
    };

    const handleRemoveCover = async () => {
        setCoverBusy(true);
        try {
            await removeCoverImage(uid);
            toast.success("Cover photo removed");
        } catch (err) {
            console.error("Error removing cover photo:", err);
            toast.error("Couldn't remove the cover photo. Please try again.");
        } finally {
            setCoverBusy(false);
        }
    };

    return (
        <form onSubmit={handleSave} className="flex flex-col gap-4 lg:w-[35%] py-4 border-t border-gray-100">
            <div className="flex items-start justify-between gap-3">
                <div>
                    <h3 className="text-sm font-bold text-gray-900">Public profile</h3>
                    <p className="text-[11px] text-gray-500">
                        Everyone sees this on your profile page, next to your products, courses, events and consultations.
                    </p>
                </div>
                <a
                    href={publicProfileUrl(uid)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-[11px] font-semibold text-amber-700 hover:text-amber-900 flex items-center gap-1 shrink-0"
                >
                    View my profile
                    <ExternalLink className="w-3 h-3" />
                </a>
            </div>

            {/* Cover photo */}
            <div className="space-y-2">
                <Label>Cover photo</Label>
                <div className="relative w-full aspect-[3/1] rounded-xl overflow-hidden border border-amber-200 bg-gradient-to-br from-[#FFDB58] via-amber-200 to-orange-100 flex items-center justify-center">
                    {cover ? (
                        <img src={cover} alt="Cover" className="w-full h-full object-cover" />
                    ) : (
                        <ImageIcon className="w-8 h-8 text-amber-700/50" />
                    )}
                    {coverBusy && (
                        <div className="absolute inset-0 bg-white/60 flex items-center justify-center">
                            <MiniSpinner size="sm" />
                        </div>
                    )}
                </div>
                <p className="text-[11px] text-gray-400">A wide photo works best (about 3 times wider than tall). Max 5MB.</p>
                <div className="flex gap-2">
                    <Button
                        type="button"
                        size="sm"
                        onClick={() => document.getElementById("cover-input-provider")?.click()}
                        disabled={coverBusy}
                        className="h-8 gap-1 text-xs bg-primary text-black hover:bg-primary/90"
                    >
                        <Upload className="w-3 h-3" />
                        {cover ? "Change" : "Upload"}
                    </Button>
                    {cover && (
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={handleRemoveCover}
                            disabled={coverBusy}
                            className="h-8 gap-1 text-xs"
                        >
                            <X className="w-3 h-3" />
                            Remove
                        </Button>
                    )}
                </div>
                <input
                    id="cover-input-provider"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    disabled={coverBusy}
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) handleCover(file);
                    }}
                />
            </div>

            {/* Bio */}
            <div>
                <Label htmlFor="publicBio" className="py-3">About you</Label>
                <Textarea
                    id="publicBio"
                    value={values.publicBio}
                    onChange={(e) => set("publicBio")(e.target.value)}
                    maxLength={PUBLIC_BIO_MAX}
                    rows={5}
                    placeholder="What you sell, teach or advise on, and your experience."
                />
                <div className="flex justify-between gap-2 mt-1">
                    <p className="text-[11px] text-gray-400">
                        Don't include phone numbers or emails; they're hidden. Buyers message you in the app.
                    </p>
                    <span className="text-[11px] text-gray-400 shrink-0">
                        {values.publicBio.length}/{PUBLIC_BIO_MAX}
                    </span>
                </div>
                {errors.publicBio && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.publicBio}</p>}
            </div>

            {/* Location */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                    <Label htmlFor="publicCity" className="py-3">City</Label>
                    <Input
                        id="publicCity"
                        value={values.publicCity}
                        maxLength={PUBLIC_PLACE_MAX}
                        onChange={(e) => set("publicCity")(e.target.value)}
                        placeholder="e.g. Ikeja"
                    />
                    {errors.publicCity && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.publicCity}</p>}
                </div>
                <div>
                    <Label htmlFor="publicState" className="py-3">State</Label>
                    <Select
                        value={values.publicState || NO_STATE}
                        onValueChange={(v) => set("publicState")(v === NO_STATE ? "" : v)}
                    >
                        <SelectTrigger id="publicState" className="w-full">
                            <SelectValue placeholder="Choose a state" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value={NO_STATE}>Not shown</SelectItem>
                            {NIGERIAN_STATES.map((s) => (
                                <SelectItem key={s} value={s}>
                                    {s}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                    {errors.publicState && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.publicState}</p>}
                </div>
            </div>
            <p className="text-[11px] text-gray-400 -mt-2">Shown on your profile. Your exact address is never shown.</p>

            <Button
                type="submit"
                disabled={saving || !dirty}
                className="bg-[#FFDB58] hover:bg-[#ebd550] text-gray-900 font-medium"
            >
                {saving ? (
                    <>
                        <MiniSpinner size="sm" className="mr-2" />
                        Saving...
                    </>
                ) : (
                    "Save public profile"
                )}
            </Button>
        </form>
    );
}
