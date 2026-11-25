import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useFieldArray, useForm, type FieldError } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { collection, doc, serverTimestamp, writeBatch } from "firebase/firestore";
import { ArrowLeft, MapPin, Plus, Star, Trash2, Truck } from "lucide-react";
import { toast } from "sonner";
import type { ShippingProfile } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";
import { HandlingTimeCard } from "@/components/marketplace/handling-time-card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    RATE_TYPES,
    RATE_TYPE_LABELS,
    describeDestination,
    fetchProviderProfiles,
    formToProfileFields,
    makeProfileSchema,
    newRateId,
    profileToForm,
    starterRates,
    useShippingReference,
    type ProfileFormInput,
    type ProfileFormValues,
} from "@/lib/shipping";

const inputClass = "w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400";
const naira = (n: number) => `₦${n.toLocaleString("en-NG")}`;

function FieldMessage({ error }: { error?: FieldError | { message?: string } }) {
    return error?.message ? <p className="text-[11px] font-semibold text-red-600">{error.message}</p> : null;
}

export default function ProviderShippingPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const { regions, zones, settings, loading: refLoading } = useShippingReference();
    const [profiles, setProfiles] = useState<ShippingProfile[]>([]);
    const [loading, setLoading] = useState(true);
    // null = list view; "new" or a profile id = editing
    const [editing, setEditing] = useState<string | null>(null);

    const load = useCallback(async () => {
        if (!user?.uid) return;
        try {
            setProfiles(await fetchProviderProfiles(user.uid));
        } catch (err) {
            console.error("Error loading shipping profiles:", err);
            toast.error("Failed to load your shipping prices");
        } finally {
            setLoading(false);
        }
    }, [user?.uid]);

    useEffect(() => {
        load();
    }, [load]);

    const handleMakeDefault = async (profile: ShippingProfile) => {
        const batch = writeBatch(db);
        for (const p of profiles) {
            if (p.isDefault !== (p.id === profile.id)) {
                batch.update(doc(db, "shipping_profiles", p.id), { isDefault: p.id === profile.id, updatedAt: serverTimestamp() });
            }
        }
        try {
            await batch.commit();
            toast.success(`"${profile.name}" is now your default`);
            await load();
        } catch (err) {
            console.error("Error setting default shipping profile:", err);
            toast.error(err instanceof Error ? err.message : "Failed to update");
        }
    };

    const handleDelete = async (profile: ShippingProfile) => {
        const others = profiles.filter((p) => p.id !== profile.id);
        const warning = others.length === 0 ?
            "Delete your only price list? Your products will go back to the flat delivery fee." :
            "Delete this price list? Products using it will use your default instead.";
        if (!window.confirm(warning)) return;
        const batch = writeBatch(db);
        batch.delete(doc(db, "shipping_profiles", profile.id));
        if (profile.isDefault && others.length > 0) {
            batch.update(doc(db, "shipping_profiles", others[0].id), { isDefault: true, updatedAt: serverTimestamp() });
        }
        try {
            await batch.commit();
            toast.success("Price list deleted");
            await load();
        } catch (err) {
            console.error("Error deleting shipping profile:", err);
            toast.error(err instanceof Error ? err.message : "Failed to delete");
        }
    };

    if (loading || refLoading) {
        return (
            <div className="w-full max-w-4xl mx-auto px-4 py-8 space-y-4">
                <div className="h-6 w-48 bg-slate-100 rounded animate-pulse" />
                <div className="h-64 bg-slate-100 rounded-3xl animate-pulse" />
            </div>
        );
    }

    if (editing) {
        const existing = profiles.find((p) => p.id === editing) || null;
        return (
            <ProfileEditor
                key={editing}
                profile={existing}
                isOnlyProfile={profiles.length === 0 || (profiles.length === 1 && !!existing)}
                regions={regions}
                zones={zones}
                maxFee={settings.maxShippingFee}
                onCancel={() => setEditing(null)}
                onSaved={async () => {
                    setEditing(null);
                    await load();
                }}
                otherProfiles={profiles.filter((p) => p.id !== editing)}
            />
        );
    }

    return (
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            <button
                onClick={() => navigate("/marketplace/products")}
                className="flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer"
            >
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Products</span>
            </button>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                    <h1 className="text-2xl sm:text-3xl font-black text-gray-950 tracking-tight flex items-center gap-2.5">
                        <Truck className="w-7 h-7 text-amber-600" />
                        <span>Delivery Prices</span>
                    </h1>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        Set what buyers pay for delivery depending on where they are. Checkout uses the closest match.
                    </p>
                </div>
                {profiles.length > 0 && (
                    <Button
                        onClick={() => setEditing("new")}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs h-10 rounded-xl shadow-xs cursor-pointer"
                    >
                        <Plus className="w-4 h-4 mr-1.5" />
                        New Price List
                    </Button>
                )}
            </div>

            <HandlingTimeCard />

            {profiles.length === 0 ? (
                <div className="bg-white p-6 sm:p-8 rounded-3xl border border-slate-200 shadow-xs text-center space-y-3">
                    <MapPin className="w-10 h-10 text-amber-600 mx-auto" />
                    <h2 className="font-black text-gray-950">You haven't set delivery prices yet</h2>
                    <p className="text-xs text-gray-500 max-w-md mx-auto">
                        Until you do, buyers pay a flat {naira(settings.legacyFlatFee)} (or the fee on each product, if higher) wherever they are.
                        Set prices for your own state, other states and the rest of Nigeria.
                    </p>
                    <Button
                        onClick={() => setEditing("new")}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs h-10 rounded-xl shadow-xs cursor-pointer"
                    >
                        <Plus className="w-4 h-4 mr-1.5" />
                        Set Delivery Prices
                    </Button>
                </div>
            ) : (
                <div className="space-y-4">
                    {profiles.map((p) => (
                        <div key={p.id} className="bg-white p-5 rounded-3xl border border-slate-200 shadow-xs space-y-3">
                            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h2 className="font-black text-gray-950">{p.name}</h2>
                                        {p.isDefault && <Badge className="bg-amber-100 text-amber-800 text-[10px]">Default</Badge>}
                                    </div>
                                    <p className="text-[11px] text-gray-500 mt-0.5">
                                        Ships from {regions.find((r) => r.code === p.origin?.stateCode)?.name || p.origin?.stateCode || "—"}
                                        {p.pickup?.available ? " · Pickup available" : ""}
                                    </p>
                                </div>
                                <div className="flex items-center gap-2 flex-wrap">
                                    {!p.isDefault && (
                                        <Button variant="outline" onClick={() => handleMakeDefault(p)} className="text-xs h-8 rounded-xl">
                                            <Star className="w-3.5 h-3.5 mr-1" /> Make default
                                        </Button>
                                    )}
                                    <Button variant="outline" onClick={() => setEditing(p.id)} className="text-xs h-8 rounded-xl">Edit</Button>
                                    <Button variant="outline" onClick={() => handleDelete(p)} className="text-xs h-8 rounded-xl text-red-600">
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </Button>
                                </div>
                            </div>
                            <div className="divide-y divide-slate-100 border border-slate-100 rounded-2xl">
                                {p.rates.map((r) => (
                                    <div key={r.id} className="flex items-center justify-between px-3 py-2 text-xs">
                                        <span className="font-bold text-gray-800">{describeDestination(r, regions, zones)}</span>
                                        <span className="text-gray-600">
                                            <span className="font-black text-gray-950">{r.fee === 0 ? "Free" : naira(r.fee)}</span>
                                            {" · "}{r.etaMinDays === r.etaMaxDays ? `${r.etaMinDays}` : `${r.etaMinDays}–${r.etaMaxDays}`} days
                                            {r.freeAbove ? ` · free over ${naira(r.freeAbove)}` : ""}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ))}
                    <p className="text-[11px] text-gray-500">
                        Products use your default price list unless you pick another one on the product. Buyers outside every destination you list can't order delivery from you.
                    </p>
                </div>
            )}
        </div>
    );
}

function ProfileEditor(props: {
    profile: ShippingProfile | null;
    otherProfiles: ShippingProfile[];
    isOnlyProfile: boolean;
    regions: ReturnType<typeof useShippingReference>["regions"];
    zones: ReturnType<typeof useShippingReference>["zones"];
    maxFee: number;
    onCancel: () => void;
    onSaved: () => void | Promise<void>;
}) {
    const { profile, otherProfiles, isOnlyProfile, regions, zones, maxFee, onCancel, onSaved } = props;
    const { user } = useAuth();
    const schema = useMemo(() => makeProfileSchema(maxFee), [maxFee]);

    const defaultValues: ProfileFormInput = profile ? profileToForm(profile) : {
        name: isOnlyProfile ? "Default" : "",
        isDefault: isOnlyProfile,
        originStateCode: "",
        originCityId: "",
        pickupAvailable: false,
        pickupAddress: "",
        rates: starterRates(),
    };

    const { register, control, handleSubmit, watch, setValue, formState: { errors, isSubmitting } } =
        useForm<ProfileFormInput, unknown, ProfileFormValues>({ resolver: zodResolver(schema), defaultValues });
    const { fields, append, remove } = useFieldArray({ control, name: "rates" });

    const originStateCode = watch("originStateCode");
    const pickupAvailable = watch("pickupAvailable");
    const rates = watch("rates");
    const originRegion = regions.find((r) => r.code === originStateCode);

    const onSubmit = async (values: ProfileFormValues) => {
        if (!user?.uid) return;
        // There is always exactly one default: the only profile is it, and choosing a new one clears the old.
        const isDefault = isOnlyProfile || values.isDefault || !otherProfiles.some((p) => p.isDefault);
        const ref = profile ? doc(db, "shipping_profiles", profile.id) : doc(collection(db, "shipping_profiles"));
        const batch = writeBatch(db);
        batch.set(ref, {
            ...formToProfileFields({ ...values, isDefault }, user.uid),
            ...(profile ? {} : { createdAt: serverTimestamp() }),
            updatedAt: serverTimestamp(),
        }, { merge: true });
        if (isDefault) {
            for (const p of otherProfiles.filter((o) => o.isDefault)) {
                batch.update(doc(db, "shipping_profiles", p.id), { isDefault: false, updatedAt: serverTimestamp() });
            }
        }
        try {
            await batch.commit();
            toast.success(profile ? "Delivery prices updated" : "Delivery prices saved");
            await onSaved();
        } catch (err) {
            console.error("Error saving shipping profile:", err);
            toast.error(err instanceof Error ? err.message : "Failed to save delivery prices");
        }
    };

    return (
        <div className="w-full max-w-4xl mx-auto px-3 sm:px-6 py-6 pb-24 space-y-6">
            <button onClick={onCancel} className="flex items-center gap-1.5 text-xs font-bold text-gray-600 hover:text-gray-900 cursor-pointer">
                <ArrowLeft className="w-4 h-4" />
                <span>Back to Delivery Prices</span>
            </button>

            <form onSubmit={handleSubmit(onSubmit)} noValidate className="bg-white p-5 sm:p-7 rounded-3xl border border-slate-200 shadow-xs space-y-6">
                <div>
                    <h1 className="text-xl sm:text-2xl font-black text-gray-950 tracking-tight">
                        {profile ? "Edit Delivery Prices" : "New Delivery Price List"}
                    </h1>
                    <p className="text-xs text-gray-500 mt-0.5">
                        Checkout picks the most specific price: a named state beats your region rows, which beat "Rest of Nigeria".
                    </p>
                </div>

                {/* SECTION 1: WHERE YOU SHIP FROM */}
                <div className="space-y-3">
                    <h3 className="font-extrabold text-sm text-gray-950 border-b border-slate-100 pb-2">1. Where you ship from</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Price list name *</label>
                            <input {...register("name")} placeholder="e.g. Default, Bulky items" className={inputClass} />
                            <FieldMessage error={errors.name} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">State *</label>
                            <select
                                {...register("originStateCode", { onChange: () => setValue("originCityId", "") })}
                                className={`${inputClass} cursor-pointer`}
                            >
                                <option value="">-- Select state --</option>
                                {regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                            </select>
                            <FieldMessage error={errors.originStateCode} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">City / Area</label>
                            <select {...register("originCityId")} disabled={!originRegion} className={`${inputClass} cursor-pointer`}>
                                <option value="">-- Other / not listed --</option>
                                {originRegion?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                            </select>
                        </div>
                    </div>
                    {!isOnlyProfile && (
                        <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-900">
                            <input type="checkbox" {...register("isDefault")} className="accent-amber-500 rounded" />
                            <span>Use for products that don't pick a price list (default)</span>
                        </label>
                    )}
                </div>

                {/* SECTION 2: DELIVERY PRICES */}
                <div className="space-y-3">
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                        <h3 className="font-extrabold text-sm text-gray-950">2. Delivery prices ({fields.length})</h3>
                        <button
                            type="button"
                            onClick={() => append({ id: newRateId(), type: "state", stateCode: "", fee: NaN, etaMinDays: 2, etaMaxDays: 4 })}
                            className="text-xs font-bold text-amber-700 hover:text-amber-800 cursor-pointer"
                        >
                            + Add destination
                        </button>
                    </div>
                    <FieldMessage error={errors.rates?.root ?? (errors.rates as { message?: string } | undefined)} />

                    {fields.map((field, i) => {
                        const type = rates?.[i]?.type;
                        const rowErrors = errors.rates?.[i];
                        return (
                            <div key={field.id} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-gray-600">Delivering to</label>
                                        <select {...register(`rates.${i}.type`)} className={`${inputClass} bg-white cursor-pointer`}>
                                            {RATE_TYPES.map((t) => <option key={t} value={t}>{RATE_TYPE_LABELS[t]}</option>)}
                                        </select>
                                        <FieldMessage error={rowErrors?.type} />
                                    </div>
                                    {type === "state" && (
                                        <div className="space-y-1">
                                            <label className="text-[11px] font-bold text-gray-600">State</label>
                                            <select {...register(`rates.${i}.stateCode`)} className={`${inputClass} bg-white cursor-pointer`}>
                                                <option value="">-- Select state --</option>
                                                {regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                                            </select>
                                            <FieldMessage error={rowErrors?.stateCode} />
                                        </div>
                                    )}
                                    {type === "zone" && (
                                        <div className="space-y-1">
                                            <label className="text-[11px] font-bold text-gray-600">Region</label>
                                            <select {...register(`rates.${i}.zoneId`)} className={`${inputClass} bg-white cursor-pointer`}>
                                                <option value="">-- Select region --</option>
                                                {zones.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                                            </select>
                                            <FieldMessage error={rowErrors?.zoneId} />
                                        </div>
                                    )}
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-gray-600">Fee (₦) *</label>
                                        <input type="number" min={0} {...register(`rates.${i}.fee`, { valueAsNumber: true })} placeholder="e.g. 3000" className={`${inputClass} bg-white font-bold`} />
                                        <FieldMessage error={rowErrors?.fee} />
                                    </div>
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-gray-600">Earliest (days)</label>
                                        <input type="number" min={0} {...register(`rates.${i}.etaMinDays`, { valueAsNumber: true })} className={`${inputClass} bg-white`} />
                                        <FieldMessage error={rowErrors?.etaMinDays} />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-gray-600">Latest (days)</label>
                                        <input type="number" min={0} {...register(`rates.${i}.etaMaxDays`, { valueAsNumber: true })} className={`${inputClass} bg-white`} />
                                        <FieldMessage error={rowErrors?.etaMaxDays} />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-gray-600">Each extra item (₦)</label>
                                        <input type="number" min={0} {...register(`rates.${i}.additionalItemFee`, { valueAsNumber: true })} placeholder="Optional" className={`${inputClass} bg-white`} />
                                        <FieldMessage error={rowErrors?.additionalItemFee} />
                                    </div>
                                    <div className="space-y-1">
                                        <label className="text-[11px] font-bold text-gray-600">Free over (₦)</label>
                                        <input type="number" min={1} {...register(`rates.${i}.freeAbove`, { valueAsNumber: true })} placeholder="Optional" className={`${inputClass} bg-white`} />
                                        <FieldMessage error={rowErrors?.freeAbove} />
                                    </div>
                                </div>
                                {fields.length > 1 && (
                                    <button type="button" onClick={() => remove(i)} className="flex items-center gap-1 text-[11px] font-bold text-red-600 cursor-pointer">
                                        <Trash2 className="w-3.5 h-3.5" /> Remove
                                    </button>
                                )}
                            </div>
                        );
                    })}
                    <p className="text-[11px] text-gray-500">
                        Buyers in places none of these rows cover can't order delivery from you. Add "Rest of Nigeria" to deliver everywhere.
                    </p>
                </div>

                {/* SECTION 3: PICKUP */}
                <div className="space-y-3">
                    <h3 className="font-extrabold text-sm text-gray-950 border-b border-slate-100 pb-2">3. Pickup</h3>
                    <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-900">
                        <input type="checkbox" {...register("pickupAvailable")} className="accent-amber-500 rounded" />
                        <span>Buyers can pick up from me</span>
                    </label>
                    {pickupAvailable && (
                        <div className="space-y-1">
                            <label className="text-[11px] font-bold text-gray-600">Pickup address *</label>
                            <input {...register("pickupAddress")} placeholder="Shop number, plaza name, street, city" className={inputClass} />
                            <FieldMessage error={errors.pickupAddress} />
                        </div>
                    )}
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-slate-100">
                    <Button type="button" variant="outline" onClick={onCancel} className="text-xs rounded-xl">Cancel</Button>
                    <Button
                        type="submit"
                        disabled={isSubmitting}
                        className="bg-[#FFDB58] hover:bg-[#ffd13d] text-gray-950 font-black text-xs px-6 py-2.5 rounded-xl shadow-xs cursor-pointer"
                    >
                        {isSubmitting ? "Saving..." : "Save Delivery Prices"}
                    </Button>
                </div>
            </form>
        </div>
    );
}
