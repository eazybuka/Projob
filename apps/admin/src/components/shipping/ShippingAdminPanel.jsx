import { useEffect, useMemo, useState } from "react";
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import { MapPin, Plus, Save, Search, ShoppingBag, Truck, X } from "lucide-react";
import toast from "react-hot-toast";
import { db } from "../../config/firebase";

// Marketplace shipping reference data (docs/specs/0008-marketplace-shipping-rates.md §4.4):
// the fee limits checkout clamps to, the zones providers price by, the states and
// cities buyers pick from, and a read-only view of every provider's price lists.
// The server (functions/src/payments/shipping.ts) reads all of this when pricing.

const DEFAULT_SETTINGS = { minShippingFee: 0, maxShippingFee: 50000, legacyFlatFee: 2500 };
const inputClass = "w-full px-3 py-2 rounded-xl bg-gray-50 border border-gray-200 text-xs text-gray-900 focus:outline-none focus:ring-1 focus:ring-amber-400";
const naira = (n) => `₦${Number(n || 0).toLocaleString("en-NG")}`;
const slug = (name) => name.toLowerCase().replace(/\(.*?\)/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");

function Section({ title, icon: Icon, children, action }) {
    return (
        <div className="p-5 rounded-2xl bg-white border border-gray-200 shadow-xs space-y-4">
            <div className="flex items-center justify-between gap-3">
                <h3 className="font-black text-sm text-gray-900 flex items-center gap-2">
                    <Icon className="w-4 h-4 text-amber-600" />
                    {title}
                </h3>
                {action}
            </div>
            {children}
        </div>
    );
}

// ---------------------------------------------------------------- minimum order
// Spec 0009: a cart checkout's items total (today's prices, before coupons,
// credit and delivery) must reach this. Team-up orders are exempt. The server
// (functions/src/payments/checkout-minimum.ts) uses ₦10,000 when it isn't set.
const DEFAULT_MIN_ORDER = 10000;

function MinimumOrder() {
    const [value, setValue] = useState("");
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        getDoc(doc(db, "platform_settings", "marketplace"))
            .then((snap) => {
                const n = snap.exists() ? snap.data().minOrderAmount : undefined;
                setValue(String(Number.isInteger(n) && n >= 0 ? n : DEFAULT_MIN_ORDER));
            })
            .catch((err) => {
                console.error("Error loading the minimum order:", err);
                toast.error("Failed to load the minimum order");
            });
    }, []);

    const handleSave = async () => {
        const n = Number(value);
        if (value.trim() === "" || !Number.isInteger(n) || n < 0 || n > 1_000_000) {
            toast.error("The minimum order must be a whole naira amount from ₦0 to ₦1,000,000");
            return;
        }
        setSaving(true);
        try {
            await setDoc(doc(db, "platform_settings", "marketplace"), { minOrderAmount: n, updatedAt: serverTimestamp() }, { merge: true });
            toast.success(n === 0 ? "Minimum order turned off" : `Minimum order set to ${naira(n)}`);
        } catch (err) {
            console.error("Error saving the minimum order:", err);
            toast.error(err.message || "Failed to save the minimum order");
        } finally {
            setSaving(false);
        }
    };

    return (
        <Section
            title="Minimum order"
            icon={ShoppingBag}
            action={
                <button onClick={handleSave} disabled={saving || value === ""} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-gray-950 text-xs font-black cursor-pointer disabled:opacity-60">
                    <Save className="w-3.5 h-3.5" /> {saving ? "Saving…" : "Save"}
                </button>
            }
        >
            <div className="space-y-1 max-w-xs">
                <label className="text-xs font-bold text-gray-700">Minimum items total (₦)</label>
                <input type="number" min={0} step={1} value={value} onChange={(e) => setValue(e.target.value)} className={inputClass} />
                <p className="text-[11px] text-gray-500">
                    Buyers can&apos;t check out until the items in their cart add up to this, before discounts and delivery. Team-up orders are
                    exempt. 0 turns it off. Changes apply within a minute.
                </p>
            </div>
        </Section>
    );
}

// ---------------------------------------------------------------- fee limits
function FeeLimits() {
    const [values, setValues] = useState({ minShippingFee: "", maxShippingFee: "", legacyFlatFee: "" });
    const [saving, setSaving] = useState(false);

    useEffect(() => {
        getDoc(doc(db, "platform_settings", "marketplace"))
            .then((snap) => {
                const d = { ...DEFAULT_SETTINGS, ...(snap.exists() ? snap.data() : {}) };
                setValues({ minShippingFee: String(d.minShippingFee), maxShippingFee: String(d.maxShippingFee), legacyFlatFee: String(d.legacyFlatFee) });
            })
            .catch((err) => {
                console.error("Error loading shipping settings:", err);
                toast.error("Failed to load fee limits");
            });
    }, []);

    const handleSave = async () => {
        const n = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, Number(v)]));
        if (Object.values(n).some((v) => !Number.isInteger(v) || v < 0)) {
            toast.error("Fees must be whole naira amounts of ₦0 or more");
            return;
        }
        if (n.maxShippingFee < 1000 || n.maxShippingFee > 1_000_000) {
            toast.error("The maximum fee must be between ₦1,000 and ₦1,000,000");
            return;
        }
        if (n.minShippingFee > n.maxShippingFee) {
            toast.error("The minimum fee can't be more than the maximum");
            return;
        }
        if (n.legacyFlatFee > n.maxShippingFee) {
            toast.error("The flat fee can't be more than the maximum");
            return;
        }
        setSaving(true);
        try {
            await setDoc(doc(db, "platform_settings", "marketplace"), { ...n, updatedAt: serverTimestamp() }, { merge: true });
            toast.success("Fee limits saved");
        } catch (err) {
            console.error("Error saving shipping settings:", err);
            toast.error(err.message || "Failed to save fee limits");
        } finally {
            setSaving(false);
        }
    };

    const field = (key, label, help) => (
        <div className="space-y-1">
            <label className="text-xs font-bold text-gray-700">{label} (₦)</label>
            <input type="number" min={0} value={values[key]} onChange={(e) => setValues({ ...values, [key]: e.target.value })} className={inputClass} />
            <p className="text-[11px] text-gray-500">{help}</p>
        </div>
    );

    return (
        <Section
            title="Delivery fee limits"
            icon={Truck}
            action={
                <button onClick={handleSave} disabled={saving} className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-gray-950 text-xs font-black cursor-pointer disabled:opacity-60">
                    <Save className="w-3.5 h-3.5" /> {saving ? "Saving…" : "Save"}
                </button>
            }
        >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {field("minShippingFee", "Minimum fee", "Every charged fee is raised to at least this. Free delivery stays free.")}
                {field("maxShippingFee", "Maximum fee", "No fee is charged above this, whatever a provider sets.")}
                {field("legacyFlatFee", "Flat fee (no price list)", "Charged by sellers who haven't set delivery prices yet.")}
            </div>
        </Section>
    );
}

// ---------------------------------------------------------------- zones
function Zones({ regions }) {
    const [zones, setZones] = useState([]);
    const [editing, setEditing] = useState(null); // { id, name, stateCodes, isActive, isNew }

    const load = async () => {
        try {
            const snap = await getDocs(collection(db, "shipping_zones"));
            setZones(snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name)));
        } catch (err) {
            console.error("Error loading zones:", err);
            toast.error("Failed to load zones");
        }
    };
    useEffect(() => {
        load();
    }, []);

    const stateName = (code) => regions.find((r) => r.code === code)?.name || code;

    const handleSave = async () => {
        const name = editing.name.trim();
        if (name.length < 2 || name.length > 40) {
            toast.error("Zone names must be 2–40 characters");
            return;
        }
        if (editing.stateCodes.length === 0) {
            toast.error("Pick at least one state for this zone");
            return;
        }
        const id = editing.isNew ? slug(name) : editing.id;
        if (editing.isNew && (!id || zones.some((z) => z.id === id))) {
            toast.error("A zone with that name already exists");
            return;
        }
        try {
            await setDoc(doc(db, "shipping_zones", id), {
                name,
                stateCodes: [...editing.stateCodes].sort(),
                isActive: editing.isActive,
                updatedAt: serverTimestamp(),
            }, { merge: true });
            toast.success(`Zone "${name}" saved`);
            setEditing(null);
            load();
        } catch (err) {
            console.error("Error saving zone:", err);
            toast.error(err.message || "Failed to save zone");
        }
    };

    const toggleState = (code) => {
        const has = editing.stateCodes.includes(code);
        setEditing({ ...editing, stateCodes: has ? editing.stateCodes.filter((c) => c !== code) : [...editing.stateCodes, code] });
    };

    return (
        <Section
            title={`Zones (${zones.length})`}
            icon={MapPin}
            action={
                !editing && (
                    <button onClick={() => setEditing({ id: "", name: "", stateCodes: [], isActive: true, isNew: true })} className="flex items-center gap-1 text-xs font-bold text-amber-700 cursor-pointer">
                        <Plus className="w-3.5 h-3.5" /> Add zone
                    </button>
                )
            }
        >
            <p className="text-[11px] text-gray-500">
                Providers can price a whole zone in one row. A state can be in more than one zone. Turning a zone off makes rates that use it stop matching.
            </p>

            {editing ? (
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Zone name</label>
                            <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} placeholder="e.g. South-West" className={inputClass} />
                        </div>
                        <label className="flex items-center gap-2 text-xs font-bold text-gray-800 pt-6 cursor-pointer">
                            <input type="checkbox" checked={editing.isActive} onChange={(e) => setEditing({ ...editing, isActive: e.target.checked })} className="accent-amber-500" />
                            Active
                        </label>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-1.5">
                        {regions.map((r) => (
                            <label key={r.code} className="flex items-center gap-1.5 text-[11px] text-gray-800 cursor-pointer">
                                <input type="checkbox" checked={editing.stateCodes.includes(r.code)} onChange={() => toggleState(r.code)} className="accent-amber-500" />
                                {r.name}
                            </label>
                        ))}
                    </div>
                    <div className="flex justify-end gap-2">
                        <button onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-xl border border-gray-200 text-xs font-bold cursor-pointer">Cancel</button>
                        <button onClick={handleSave} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save zone</button>
                    </div>
                </div>
            ) : (
                <div className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
                    {zones.map((z) => (
                        <div key={z.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs">
                            <div>
                                <span className="font-bold text-gray-900">{z.name}</span>
                                {!z.isActive && <span className="ml-2 text-[10px] font-bold text-gray-400">OFF</span>}
                                <p className="text-[11px] text-gray-500 mt-0.5">{(z.stateCodes || []).map(stateName).join(", ")}</p>
                            </div>
                            <button onClick={() => setEditing({ ...z, stateCodes: z.stateCodes || [], isNew: false })} className="text-xs font-bold text-amber-700 cursor-pointer shrink-0">Edit</button>
                        </div>
                    ))}
                </div>
            )}
        </Section>
    );
}

// ---------------------------------------------------------------- states & cities
function StatesAndCities({ regions, onSaved }) {
    const [selectedCode, setSelectedCode] = useState("");
    const [draft, setDraft] = useState(null); // { name, aliasesText, cities: [{id, name}], isActive }
    const [newCity, setNewCity] = useState("");

    useEffect(() => {
        const r = regions.find((x) => x.code === selectedCode);
        setDraft(r ? { name: r.name, aliasesText: (r.aliases || []).join(", "), cities: r.cities || [], isActive: r.isActive !== false } : null);
        setNewCity("");
    }, [selectedCode, regions]);

    const addCity = () => {
        const name = newCity.trim();
        if (name.length < 2 || name.length > 60) {
            toast.error("City names must be 2–60 characters");
            return;
        }
        const id = slug(name);
        if (draft.cities.some((c) => c.id === id || c.name.toLowerCase() === name.toLowerCase())) {
            toast.error("That city is already listed");
            return;
        }
        setDraft({ ...draft, cities: [...draft.cities, { id, name }] });
        setNewCity("");
    };

    const handleSave = async () => {
        const name = draft.name.trim();
        if (name.length < 2 || name.length > 60) {
            toast.error("State names must be 2–60 characters");
            return;
        }
        if (draft.cities.some((c) => c.name.trim().length < 2)) {
            toast.error("Every city needs a name");
            return;
        }
        const aliases = draft.aliasesText.split(",").map((a) => a.trim()).filter(Boolean);
        try {
            // City ids never change once saved: provider rates and old orders point at them.
            await updateDoc(doc(db, "geo_regions", selectedCode), {
                name,
                aliases,
                cities: draft.cities.map((c) => ({ id: c.id, name: c.name.trim() })),
                isActive: draft.isActive,
                updatedAt: serverTimestamp(),
            });
            toast.success(`${name} saved`);
            onSaved();
        } catch (err) {
            console.error("Error saving state:", err);
            toast.error(err.message || "Failed to save state");
        }
    };

    return (
        <Section title={`States & cities (${regions.length})`} icon={MapPin}>
            <p className="text-[11px] text-gray-500">
                Buyers pick these at checkout; providers pick their origin from them. Renaming a city keeps its id, so existing prices still match.
            </p>
            <select value={selectedCode} onChange={(e) => setSelectedCode(e.target.value)} className={`${inputClass} cursor-pointer max-w-xs`}>
                <option value="">-- Choose a state to edit --</option>
                {regions.map((r) => <option key={r.code} value={r.code}>{r.name} ({r.code}){r.isActive === false ? " — off" : ""}</option>)}
            </select>

            {draft && (
                <div className="p-4 rounded-xl bg-gray-50 border border-gray-200 space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Name</label>
                            <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} className={inputClass} />
                        </div>
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-gray-700">Other names (comma separated)</label>
                            <input value={draft.aliasesText} onChange={(e) => setDraft({ ...draft, aliasesText: e.target.value })} placeholder="e.g. FCT, Abuja" className={inputClass} />
                        </div>
                        <label className="flex items-center gap-2 text-xs font-bold text-gray-800 pt-6 cursor-pointer">
                            <input type="checkbox" checked={draft.isActive} onChange={(e) => setDraft({ ...draft, isActive: e.target.checked })} className="accent-amber-500" />
                            Buyers can choose this state
                        </label>
                    </div>

                    <div className="space-y-1.5">
                        <label className="text-xs font-bold text-gray-700">Cities / LGAs ({draft.cities.length})</label>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                            {draft.cities.map((c, i) => (
                                <div key={c.id} className="flex items-center gap-1.5">
                                    <input
                                        value={c.name}
                                        onChange={(e) => setDraft({ ...draft, cities: draft.cities.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })}
                                        className={inputClass}
                                    />
                                    <button onClick={() => setDraft({ ...draft, cities: draft.cities.filter((_, j) => j !== i) })} className="p-1.5 text-rose-600 cursor-pointer" title="Remove">
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            ))}
                        </div>
                        <div className="flex gap-2 max-w-sm">
                            <input value={newCity} onChange={(e) => setNewCity(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addCity()} placeholder="Add a city or LGA" className={inputClass} />
                            <button onClick={addCity} className="px-3 rounded-xl border border-gray-200 text-xs font-bold cursor-pointer">Add</button>
                        </div>
                    </div>

                    <div className="flex justify-end">
                        <button onClick={handleSave} className="px-3 py-1.5 rounded-xl bg-amber-400 hover:bg-amber-500 text-xs font-black cursor-pointer">Save state</button>
                    </div>
                </div>
            )}
        </Section>
    );
}

// ---------------------------------------------------------------- provider price lists (read-only)
function ProviderPriceLists({ regions, providerNames }) {
    const [profiles, setProfiles] = useState([]);
    const [zones, setZones] = useState([]);
    const [search, setSearch] = useState("");

    useEffect(() => {
        Promise.all([getDocs(collection(db, "shipping_profiles")), getDocs(collection(db, "shipping_zones"))])
            .then(([p, z]) => {
                setProfiles(p.docs.map((d) => ({ id: d.id, ...d.data() })));
                setZones(z.docs.map((d) => ({ id: d.id, ...d.data() })));
            })
            .catch((err) => {
                console.error("Error loading price lists:", err);
                toast.error("Failed to load provider price lists");
            });
    }, []);

    const describe = (rate) => {
        const d = rate.destination || {};
        if (d.type === "state") return regions.find((r) => r.code === d.stateCode)?.name || d.stateCode;
        if (d.type === "zone") return zones.find((z) => z.id === d.zoneId)?.name || d.zoneId;
        if (d.type === "same_state") return "Within their state";
        if (d.type === "same_city") return "Within their city";
        if (d.type === "city") return d.cityId;
        return "Rest of Nigeria";
    };

    const filtered = useMemo(() => {
        const q = search.trim().toLowerCase();
        return profiles
            .filter((p) => !q || p.providerId?.toLowerCase().includes(q) || (providerNames[p.providerId] || "").toLowerCase().includes(q) || p.name?.toLowerCase().includes(q))
            .sort((a, b) => (providerNames[a.providerId] || a.providerId).localeCompare(providerNames[b.providerId] || b.providerId));
    }, [profiles, search, providerNames]);

    return (
        <Section title={`Provider price lists (${profiles.length})`} icon={Truck}>
            <p className="text-[11px] text-gray-500">
                What each seller charges by destination, for settling delivery disputes. Orders keep a copy of the rate they were charged (shippingQuote), so later edits do not change past orders.
            </p>
            <div className="relative max-w-sm">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by store name or provider id" className={`${inputClass} pl-8`} />
            </div>
            <div className="space-y-3">
                {filtered.length === 0 && <p className="text-xs text-gray-500">No price lists found.</p>}
                {filtered.map((p) => (
                    <div key={p.id} className="border border-gray-100 rounded-xl">
                        <div className="px-3 py-2 bg-gray-50 rounded-t-xl text-xs flex flex-wrap items-center gap-2">
                            <span className="font-black text-gray-900">{providerNames[p.providerId] || p.providerId}</span>
                            <span className="text-gray-500">· {p.name}</span>
                            {p.isDefault && <span className="text-[10px] font-bold text-amber-700">DEFAULT</span>}
                            <span className="text-gray-500 ml-auto">Ships from {regions.find((r) => r.code === p.origin?.stateCode)?.name || p.origin?.stateCode || "—"}</span>
                        </div>
                        <div className="divide-y divide-gray-100">
                            {(p.rates || []).map((r) => (
                                <div key={r.id} className="flex justify-between gap-2 px-3 py-1.5 text-[11px]">
                                    <span className="text-gray-800">{describe(r)}</span>
                                    <span className="text-gray-600">
                                        <span className="font-bold text-gray-900">{r.fee === 0 ? "Free" : naira(r.fee)}</span>
                                        {" · "}{r.etaMinDays}–{r.etaMaxDays} days
                                        {r.additionalItemFee ? ` · +${naira(r.additionalItemFee)}/extra item` : ""}
                                        {r.freeAbove ? ` · free over ${naira(r.freeAbove)}` : ""}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </Section>
    );
}

// ---------------------------------------------------------------- panel
export default function ShippingAdminPanel({ products = [] }) {
    const [regions, setRegions] = useState([]);

    const loadRegions = async () => {
        try {
            const snap = await getDocs(collection(db, "geo_regions"));
            setRegions(snap.docs.map((d) => ({ code: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name)));
        } catch (err) {
            console.error("Error loading states:", err);
            toast.error("Failed to load states");
        }
    };
    useEffect(() => {
        loadRegions();
    }, []);

    // Store names come from the sellers' listings already loaded on this page.
    const providerNames = useMemo(
        () => Object.fromEntries(products.filter((p) => p.providerId).map((p) => [p.providerId, p.providerName || ""])),
        [products]
    );

    if (regions.length === 0) {
        return (
            <div className="space-y-5">
                <MinimumOrder />
                <div className="p-6 rounded-2xl bg-white border border-gray-200 text-xs text-gray-600">
                    No states found. Run <code className="font-mono bg-gray-100 px-1 rounded">node scripts/seed-geo-regions.cjs</code> in functions/ to load them.
                </div>
            </div>
        );
    }

    return (
        <div className="space-y-5">
            <MinimumOrder />
            <FeeLimits />
            <Zones regions={regions} />
            <StatesAndCities regions={regions} onSaved={loadRegions} />
            <ProviderPriceLists regions={regions} providerNames={providerNames} />
        </div>
    );
}
