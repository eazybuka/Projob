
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
import { useCourseUpload } from "@/hooks/use-upload-course.ts";
import { useAuth } from "@/context/auth-context.tsx";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { useServiceProvider } from "@/hooks/use-service-provider.tsx";

function UploadCoursePage() {
    const [videoFile, setVideoFile] = useState<File | null>(null);
    const [title, setTitle] = useState("");
    const [category, setCategory] = useState("");
    const [price, setPrice] = useState("");
    const [bio, setBio] = useState("");

    const navigate = useNavigate();
    const videoInputRef = useRef<HTMLInputElement>(null);

    const { user } = useAuth();
    const providerId = user?.uid || "";

    const {
        service,
        loading: serviceLoading,
        error: serviceError
    } = useServiceProvider(providerId);

    const { uploadCourseData, loading: uploadLoading, error: uploadError, success } = useCourseUpload();

    // Combine loading states
    const loading = serviceLoading || uploadLoading;
    const error = serviceError || uploadError;

    const handleVideoClick = () => {
        videoInputRef.current?.click();
    };

    const handleVideoChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            if (!file.type.startsWith('video/')) {
                toast.error('Please select a valid video file');
                return;
            }

            const maxSize = 10 * 1024 * 1024;
            if (file.size > maxSize) {
                toast.error('Video file must be less than 10MB');
                return;
            }

            setVideoFile(file);
        }
    };

    const handleSubmit = async () => {
        if (!title.trim()) {
            toast.error('Please enter a course title');
            return;
        }

        if (!category) {
            toast.error('Please select a course category');
            return;
        }

        if (!price || Number(price) <= 0) {
            toast.error('Please enter a valid price');
            return;
        }

        if (!videoFile) {
            toast.error('Please upload a video');
            return;
        }

        if (!bio.trim()) {
            toast.error('Please write a course description');
            return;
        }

        if (!user?.uid) {
            toast.error('You must be logged in to upload a course');
            return;
        }

        try {
            await uploadCourseData(user.uid, {
                title,
                category,
                price: Number(price),
                videoFile,
                bio,
            });

            toast.success('Course uploaded successfully');
            navigate('/field-experts');
        } catch (err) {
            toast.error(`Upload failed: ${err}`);
        }
    };

    // Get verified services for dropdown
    const verifiedServices = service?.verifiedServices || [];
    const hasVerifiedServices = verifiedServices.length > 0;

    return (
        <div className={'py-4 lg:w-[45%]'}>
            <Header Title={'Upload Course'} />

            {/* Error Alert */}
            {error && (
                <Alert variant="destructive" className="mb-4">
                    <AlertDescription>{error}</AlertDescription>
                </Alert>
            )}

            {/* Success Alert */}
            {success && (
                <Alert className="mb-4 bg-green-50 border-green-200">
                    <AlertDescription className="text-green-800">
                        Course uploaded successfully!
                    </AlertDescription>
                </Alert>
            )}

            {/* No Verified Services Warning */}
            {!serviceLoading && !hasVerifiedServices && (
                <Alert className="mb-4 bg-yellow-50 border-yellow-200">
                    <AlertDescription className="text-yellow-800">
                        You don't have any verified services yet. Please add and verify your expertise first.
                    </AlertDescription>
                </Alert>
            )}

            {/* Course Title */}
            <div className={''}>
                <Label className={'py-3 mt-3'}>Course Title</Label>
                <Input
                    placeholder={'Input Course Title'}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    disabled={loading}
                />
            </div>

            {/* Course Category */}
            <div className="mt-4">
                <Label className={'py-4'}>Course Category</Label>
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
                                    ? "---Select Course Category---"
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
                            : "Add and verify your expertise to create courses"
                        }
                    </p>
                </div>
            </div>

            {/* Price */}
            <div className={'mt-4'}>
                <Label className={'py-3 mt-3'}>Price Of Course (₦)</Label>
                <Input
                    type="number"
                    placeholder={'Input Price'}
                    value={price}
                    onChange={(e) => setPrice(e.target.value)}
                    disabled={loading}
                    min="0"
                />
            </div>

            {/* Upload Video */}
            <div className="w-full flex flex-col mt-5">
                <Label className="block text-sm mb-3 text-start">
                    Upload Video
                </Label>

                <div
                    onClick={loading ? undefined : handleVideoClick}
                    className={`w-full h-32 border-2 border-dashed border-gray-300 rounded-lg ${
                        loading ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-gray-400'
                    } transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-gray-100`}
                >
                    {videoFile ? (
                        <div className="flex items-center gap-2 text-gray-700">
                            <FileIcon className="w-5 h-5" />
                            <span className="text-sm truncate max-w-48">
                                {videoFile.name}
                            </span>
                        </div>
                    ) : (
                        <>
                            <Upload className="w-8 h-8 text-gray-400" />
                            <p className="text-sm text-gray-500 text-center">
                                Click to upload a Video
                            </p>
                            <p className="text-xs text-gray-400">
                                MP4 up to 10MB
                            </p>
                        </>
                    )}
                </div>

                <input
                    ref={videoInputRef}
                    type="file"
                    onChange={handleVideoChange}
                    className="hidden"
                    accept="video/mp4,video/quicktime,video/x-msvideo"
                    disabled={loading}
                />
            </div>

            {/* Bio/Description */}
            <div className={'mt-4'}>
                <Label className={'py-3 mt-3'}>Course Description</Label>
                <Textarea
                    placeholder={'Write about the course...'}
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
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Uploading...
                        </>
                    ) : (
                        'Upload Course'
                    )}
                </Button>
            </div>
        </div>
    );
}

export default UploadCoursePage;