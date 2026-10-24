
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Button } from "@/components/ui/button.tsx";
import { File as FileIcon, Upload } from "lucide-react";
import { Textarea } from "@/components/ui/textarea.tsx";
import React, { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select.tsx";
import { Header } from "@/components/ui/header.tsx";
import { FaInfoCircle } from "react-icons/fa";
import { useConsultationUpload } from "../../hooks/use-upload-consultation.tsx";
import { useAuth } from "@/context/auth-context.tsx";
import { useServiceProvider } from "../../hooks/use-service-provider.tsx";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { toast } from "sonner";
import { z } from "zod";
import { imageFile as imageFileSchema } from "@/lib/validation";

const consultationSchema = z.object({
    title: z.string().trim().min(3, "Please enter a consultation title (at least 3 characters)").max(100, "Title must be at most 100 characters"),
    category: z.string().min(1, "Please select a category"),
    price: z.string().trim().min(1, "Please enter a valid price").transform(Number)
        .pipe(z.number({ error: "Please enter a valid price" }).int("Use a whole naira amount").min(100, "Price must be at least ₦100").max(10_000_000, "Price is too high")),
    rating: z.string().trim().min(1, "Please enter a rating between 0 and 5").transform(Number)
        .pipe(z.number({ error: "Please enter a rating between 0 and 5" }).min(0, "Please enter a rating between 0 and 5").max(5, "Please enter a rating between 0 and 5")),
    image: z.instanceof(File, { error: "Please upload an image" }),
    bio: z.string().trim().min(20, "Please write a description (at least 20 characters)").max(2000, "Description must be at most 2,000 characters"),
});

function CreateConsultation() {
    const [imageFile, setImageFile] = useState<File | null>(null);
    const [title, setTitle] = useState("");
    const [category, setCategory] = useState("");
    const [price, setPrice] = useState("");
    const [rating, setRating] = useState("");
    const [bio, setBio] = useState("");

    const navigate = useNavigate();
    const imageInputRef = useRef<HTMLInputElement>(null);

    const { user } = useAuth();
    const providerId = user?.uid || "";

    const {
        service,
        loading: serviceLoading,
        error: serviceError
    } = useServiceProvider(providerId);

    const {
        uploadConsultationData,
        loading: uploadLoading,
        error: uploadError,
        success
    } = useConsultationUpload();

    const loading = serviceLoading || uploadLoading;
    const error = serviceError || uploadError;

    const handleImageClick = () => {
        imageInputRef.current?.click();
    };

    const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            const parsedFile = imageFileSchema.safeParse(file);
            if (!parsedFile.success) {
                toast.error(parsedFile.error.issues[0].message);
                return;
            }

            setImageFile(file);
        }
    };

    const handleSubmit = async () => {
        const parsed = consultationSchema.safeParse({ title, category, price: String(price ?? ""), rating: String(rating ?? ""), image: imageFile, bio });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || 'Please check the form');
            return;
        }
        // The schema already required an image; this narrows the type for the upload below.
        if (!imageFile) return;

        if (!user?.uid) {
            toast.error('You must be logged in to create a consultation');
            return;
        }

        try {
            await uploadConsultationData(user.uid, {
                title,
                category,
                price: Number(price),
                rating: Number(rating),
                imageFile,
                bio,
            });

            toast.success('Consultation created successfully');
            navigate('/field-experts');
        } catch (err) {
            toast.error(`Upload failed: ${err}`);
        }
    };

    const verifiedServices = service?.verifiedServices || [];
    const hasVerifiedServices = verifiedServices.length > 0;

    return (
        <div className="py-4 pb-12 px-2.5 sm:px-4 md:px-6 lg:w-[45%]">
            <Header Title={'Create Consultation'} />

            {error && (
                <Alert variant="destructive" className="mb-4">
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            {success && (
                <Alert className="mb-4 bg-green-50 border-green-200">
                    <AlertDescription className="text-green-800">
                        Consultation created successfully!
                    </AlertDescription>
                </Alert>
            )}

            {!serviceLoading && !hasVerifiedServices && (
                <Alert className="mb-4 bg-yellow-50 border-yellow-200">
                    <AlertDescription className="text-yellow-800">
                        You don't have any verified services yet. Please add and verify your expertise first.
                    </AlertDescription>
                </Alert>
            )}

            {/* Consultation Title */}
            <div className={''}>
                <Label className={'py-3 mt-3'}>Consultation Title</Label>
                <Input
                    placeholder={'Input Consultation Title'}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={loading}
                />
            </div>

            {/* Category */}
            <div className="mt-4">
                <Label className={'py-4'}>Consultation Category</Label>
                <Select
                    value={category}
                    onValueChange={setCategory}
                    disabled={loading || !hasVerifiedServices}
                >
                    <SelectTrigger className="w-full">
                        <SelectValue placeholder={
                            serviceLoading
                                ? "Loading services..."
                                : hasVerifiedServices
                                    ? "---Select Category---"
                                    : "No verified services available"
                        } />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup>
                            {verifiedServices.map((service) => (
                                <SelectItem
                                    key={service.name}
                                    value={service.name.toLowerCase()}
                                >
                                    {service.name}
                                </SelectItem>
                            ))}
                        </SelectGroup>
                    </SelectContent>
                </Select>
                <div className={'flex items-center gap-3 mt-2'}>
                    <FaInfoCircle size={'15'} />
                    <p className={'text-xs'}>
                        {hasVerifiedServices
                            ? "Select from your verified services"
                            : "Add and verify your expertise to create consultations"
                        }
                    </p>
                </div>
            </div>

            {/* Price */}
            <div className={'mt-4'}>
                <Label className={'py-3 mt-3'}>Price (₦)</Label>
                <Input
                    type="number"
                    placeholder={'Input Price'}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    disabled={loading}
                    min="0"
                />
            </div>

            {/* Rating */}
            <div className={'mt-4'}>
                <Label className={'py-3 mt-3'}>Rating (0-5)</Label>
                <Input
                    type="number"
                    placeholder={'Input Rating'}
                    value={rating}
                    onChange={(e) => setRating(e.target.value)}
                    disabled={loading}
                    min="0"
                    max="5"
                    step="0.1"
                />
            </div>

            {/* Upload Image */}
            <div className="w-full flex flex-col mt-5">
                <Label className="block text-sm mb-3 text-start">
                    Upload Image
                </Label>

                <div
                    onClick={loading ? undefined : handleImageClick}
                    className={`w-full h-32 border-2 border-dashed border-gray-300 rounded-lg ${
                        loading ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-gray-400'
                    } transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100`}
                >
                    {imageFile ? (
                        <div className="flex items-center gap-2 text-gray-700">
                            <FileIcon className="w-5 h-5" />
                            <span className="text-sm truncate max-w-48">
                                {imageFile.name}
                            </span>
                        </div>
                    ) : (
                        <>
                            <Upload className="w-8 h-8 text-gray-400" />
                            <p className="text-sm text-gray-500 text-center">
                                Click to upload an Image
                            </p>
                            <p className="text-xs text-gray-400">
                                PNG, JPG up to 5MB
                            </p>
                        </>
                    )}
                </div>

                <input
                    ref={imageInputRef}
                    type="file"
                    onChange={handleImageChange}
                    className="hidden"
                    accept="image/png,image/jpeg,image/jpg,image/webp"
                    disabled={loading}
                />
            </div>

            {/* Bio/Description */}
            <div className={'mt-4'}>
                <Label className={'py-3 mt-3'}>Write a description</Label>
                <Textarea
                    placeholder={'Write Something...'}
                    className={'h-[120px]'}
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    disabled={loading}
                />
            </div>

            {/* Submit Button */}
            <div className={'flex w-full py-10'}>
                <Button
                    className={'bg-[#E6C34F] px-6 py-5 mt-4 w-full'}
                    onClick={handleSubmit}
                    disabled={loading || !hasVerifiedServices}
                >
                    {uploadLoading ? (
                        <>
                            <MiniSpinner size="sm" className="mr-2" />
                            Creating...
                        </>
                    ) : (
                        'Create Consultation'
                    )}
                </Button>
            </div>
        </div>
    );
}

export default CreateConsultation;