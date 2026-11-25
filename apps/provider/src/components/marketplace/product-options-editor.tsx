import { Plus, Trash2, ImageIcon } from "lucide-react";
import { MAX_PRODUCT_ATTRIBUTES, type ProductAttribute, type ProductVariant } from "@easybuka/shared";

// The product page (spec 0009) shows options as swatches (with their photo) or chips, and a
// specifications table. These are the editor sections that fill them.

const input =
    "w-full px-3 py-2 rounded-xl bg-slate-50 border border-slate-200 text-xs text-gray-900 focus:outline-hidden focus:ring-1 focus:ring-amber-400";

interface OptionsEditorProps {
    enabled: boolean;
    variants: ProductVariant[];
    images: string[];
    /** Price and stock are locked while a flash sale runs. */
    locked?: boolean;
    onToggle: (on: boolean) => void;
    onAdd: () => void;
    onChange: (idx: number, field: keyof ProductVariant, value: unknown) => void;
    onRemove: (idx: number) => void;
}

/** Options such as sizes or colours, each with its own price, stock and (optionally) photo. */
export function OptionsEditor({ enabled, variants, images, locked, onToggle, onAdd, onChange, onRemove }: OptionsEditorProps) {
    return (
        <div className="space-y-3 p-4 rounded-2xl bg-slate-50 border border-slate-200">
            <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-gray-900">
                <input
                    type="checkbox"
                    checked={enabled}
                    disabled={locked}
                    onChange={(e) => {
                        onToggle(e.target.checked);
                        if (e.target.checked && variants.length === 0) onAdd();
                    }}
                    className="accent-amber-500 rounded"
                />
                <span>This product comes in options (sizes, colours, models)</span>
            </label>
            {enabled && (
                <>
                    <p className="text-[11px] text-gray-500">
                        Buyers pick one option. Give each its own price and stock; choose a photo so buyers see that colour or model. Options
                        with a photo show as picture swatches, the rest as buttons. Products with options can't use flash sales or Team up.
                    </p>
                    <div className="space-y-2">
                        {variants.map((v, idx) => (
                            <div key={v.id} className="grid grid-cols-12 gap-2 items-center bg-white p-2.5 rounded-xl border border-slate-200">
                                <input
                                    aria-label="Option name"
                                    value={v.title}
                                    onChange={(e) => onChange(idx, "title", e.target.value)}
                                    placeholder="e.g. Black / XL"
                                    maxLength={60}
                                    className={`${input} col-span-12 sm:col-span-4`}
                                />
                                <input
                                    aria-label="Option price"
                                    type="number"
                                    value={v.price}
                                    disabled={locked}
                                    onChange={(e) => onChange(idx, "price", e.target.value)}
                                    placeholder="Price ₦"
                                    className={`${input} col-span-4 sm:col-span-2`}
                                />
                                <input
                                    aria-label="Option stock"
                                    type="number"
                                    value={v.stock}
                                    onChange={(e) => onChange(idx, "stock", e.target.value)}
                                    placeholder="Stock"
                                    className={`${input} col-span-3 sm:col-span-2`}
                                />
                                <select
                                    aria-label="Option photo"
                                    value={v.imageUrl || ""}
                                    onChange={(e) => onChange(idx, "imageUrl", e.target.value || undefined)}
                                    className={`${input} col-span-4 sm:col-span-3 cursor-pointer`}
                                >
                                    <option value="">No photo</option>
                                    {images.map((url, i) => (
                                        <option key={url} value={url}>
                                            Photo {i + 1}
                                        </option>
                                    ))}
                                </select>
                                <div className="col-span-1 flex items-center justify-end gap-1">
                                    {v.imageUrl ? (
                                        <img src={v.imageUrl} alt="" className="w-7 h-7 rounded-md object-cover border border-slate-200 hidden sm:block" />
                                    ) : (
                                        <ImageIcon className="w-4 h-4 text-gray-300 hidden sm:block" />
                                    )}
                                    <button
                                        type="button"
                                        onClick={() => onRemove(idx)}
                                        aria-label="Remove option"
                                        className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                    >
                                        <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                    {variants.length < 30 && (
                        <button type="button" onClick={onAdd} className="flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline cursor-pointer">
                            <Plus className="w-3.5 h-3.5" /> Add option
                        </button>
                    )}
                    {images.length === 0 && <p className="text-[11px] text-gray-400">Upload product photos above to give options a photo.</p>}
                </>
            )}
        </div>
    );
}

interface SpecsEditorProps {
    rows: ProductAttribute[];
    onChange: (rows: ProductAttribute[]) => void;
}

/** The specifications table buyers see under "Item details": name and value rows. */
export function SpecsEditor({ rows, onChange }: SpecsEditorProps) {
    const set = (idx: number, field: keyof ProductAttribute, value: string) =>
        onChange(rows.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
    return (
        <div className="space-y-2">
            <label className="text-xs font-bold text-gray-700">Specifications</label>
            <p className="text-[11px] text-gray-500">Shown as a table on the product page, e.g. Brand: Bosch, Voltage: 18V, Warranty: 1 year.</p>
            {rows.map((r, idx) => (
                <div key={idx} className="flex items-center gap-2">
                    <input
                        aria-label="Specification name"
                        value={r.name}
                        onChange={(e) => set(idx, "name", e.target.value)}
                        placeholder="e.g. Voltage"
                        maxLength={40}
                        className={`${input} w-2/5`}
                    />
                    <input
                        aria-label="Specification value"
                        value={r.value}
                        onChange={(e) => set(idx, "value", e.target.value)}
                        placeholder="e.g. 18V"
                        maxLength={120}
                        className={`${input} flex-1`}
                    />
                    <button
                        type="button"
                        onClick={() => onChange(rows.filter((_, i) => i !== idx))}
                        aria-label="Remove specification"
                        className="p-1.5 rounded-lg text-gray-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                        <Trash2 className="w-3.5 h-3.5" />
                    </button>
                </div>
            ))}
            {rows.length < MAX_PRODUCT_ATTRIBUTES && (
                <button
                    type="button"
                    onClick={() => onChange([...rows, { name: "", value: "" }])}
                    className="flex items-center gap-1 text-xs font-bold text-amber-700 hover:underline cursor-pointer"
                >
                    <Plus className="w-3.5 h-3.5" /> Add specification
                </button>
            )}
        </div>
    );
}
