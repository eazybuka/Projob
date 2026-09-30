import { useState, useRef } from "react";
import { X, Image as ImageIcon } from "lucide-react";
import { toast } from "sonner";

interface ProfilePhotoUploadProps {
    onPhotoSelected: (file: File) => void;
    currentPhotoURL?: string;
    isLoading?: boolean;
    isRequired?: boolean;
}

export function ProfilePhotoUpload({
    onPhotoSelected,
    currentPhotoURL,
    isLoading = false,
    isRequired = false,
}: ProfilePhotoUploadProps) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const [previewURL, setPreviewURL] = useState<string | null>(currentPhotoURL || null);
    const [isDragActive, setIsDragActive] = useState(false);

    const handleFileChange = (file: File | null) => {
        if (!file) return;

        if (!file.type.startsWith("image/")) {
            toast.error("Please select a valid image file");
            return;
        }

        if (file.size > 5 * 1024 * 1024) {
            toast.error("Image size must be less than 5MB");
            return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
            setPreviewURL(reader.result as string);
            onPhotoSelected(file);
        };
        reader.readAsDataURL(file);
    };

    const handleDrag = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (e.type === "dragenter" || e.type === "dragover") {
            setIsDragActive(true);
        } else if (e.type === "dragleave") {
            setIsDragActive(false);
        }
    };

    const handleDrop = (e: React.DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setIsDragActive(false);

        const files = e.dataTransfer.files;
        if (files && files[0]) {
            handleFileChange(files[0]);
        }
    };

    const handleClear = () => {
        setPreviewURL(null);
        if (fileInputRef.current) {
            fileInputRef.current.value = "";
        }
        onPhotoSelected(null as unknown as File);
    };

    return (
        <div className="space-y-3">
            <div className="flex items-center gap-2">
                <label className="text-xs font-bold text-gray-700">
                    {isRequired ? "Profile Photo" : "Profile Photo (Optional)"}
                </label>
                {isRequired && (
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-1 rounded-full">
                        Required for Trust
                    </span>
                )}
            </div>

            {previewURL ? (
                <div className="space-y-3">
                    <div className="relative w-24 h-24 rounded-xl overflow-hidden border-2 border-amber-200 bg-gray-50">
                        <img
                            src={previewURL}
                            alt="Profile preview"
                            className="w-full h-full object-cover"
                        />
                        <button
                            type="button"
                            onClick={handleClear}
                            disabled={isLoading}
                            className="absolute top-1 right-1 bg-black/60 hover:bg-black/80 text-white rounded-full p-1 transition-all disabled:opacity-50"
                        >
                            <X className="w-3.5 h-3.5" />
                        </button>
                    </div>
                    <p className="text-xs text-gray-500">
                        {isRequired
                            ? "Your profile photo helps users know who they're hiring."
                            : "You can always add or change this later in settings."}
                    </p>
                </div>
            ) : (
                <>
                    <div
                        onDragEnter={handleDrag}
                        onDragLeave={handleDrag}
                        onDragOver={handleDrag}
                        onDrop={handleDrop}
                        className={`relative border-2 border-dashed rounded-xl p-6 transition-all cursor-pointer ${
                            isDragActive
                                ? "border-amber-400 bg-amber-50/30"
                                : "border-gray-200 bg-gray-50/50 hover:bg-gray-100/50"
                        }`}
                        onClick={() => fileInputRef.current?.click()}
                    >
                        <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleFileChange(e.target.files?.[0] || null)}
                            disabled={isLoading}
                        />

                        <div className="flex flex-col items-center justify-center gap-2 py-4">
                            <div className="p-2.5 bg-amber-100/70 rounded-lg">
                                <ImageIcon className="w-5 h-5 text-amber-600" />
                            </div>
                            <div className="text-center">
                                <p className="text-xs font-semibold text-gray-900">
                                    Click to upload or drag and drop
                                </p>
                                <p className="text-[11px] text-gray-500 mt-0.5">
                                    PNG, JPG, GIF up to 5MB
                                </p>
                            </div>
                        </div>
                    </div>

                    <p className="text-xs text-gray-500 text-center">
                        {isRequired
                            ? "Your profile photo is visible to users and increases trust."
                            : "Optional: Your profile will show initials if you skip this."}
                    </p>
                </>
            )}
        </div>
    );
}
