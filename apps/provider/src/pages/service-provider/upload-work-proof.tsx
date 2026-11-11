import { useState, useEffect, useRef, useMemo } from 'react';
import { PhoneVerificationCard } from "@/components/verification/phone-verification-card";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import { collection, addDoc, doc, getDoc, setDoc, updateDoc, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/config/firebase';
import { useAuth } from '@/context/auth-context';
import { toast } from "sonner";
import { z } from "zod";
import { documentFile, futureDate, notFutureDate, requiredFile, youtubeUrl } from "@/lib/validation";

const workProofSchema = z.object({
    videoUrl: youtubeUrl,
    selectedIdType: z.string().min(1, "Please select an ID type."),
    governmentIdFile: requiredFile("Please upload your Government Issued ID."),
    govIdExpiryDate: futureDate("Please enter or confirm your Government ID expiry date.", "Government ID appears expired. Please upload an active ID document."),
    passportFile: requiredFile("Please upload your recent passport-sized photograph."),
    utilityBillFile: requiredFile("Please upload your proof of address (utility bill)."),
    utilityBillDate: notFutureDate("Please enter your utility bill issue date.", "Utility bill issue date cannot be in the future.")
        .refine((s) => {
            const threeMonthsAgo = new Date();
            threeMonthsAgo.setMonth(threeMonthsAgo.getMonth() - 3);
            return new Date(s) >= threeMonthsAgo;
        }, "Utility bill must be issued within the last 3 months."),
});
import { performOCR } from "@/lib/utils";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { VerificationStepper } from "@/components/verification/verification-stepper";
import {
    Video,
    UploadCloud,
    FileText,
    CheckCircle2,
    AlertCircle,
    Calendar,
    Sparkles,
    Trash2,
    Eye,
    ShieldCheck,
    ArrowLeft,
    Lock,
    Info,
    Check,
    ExternalLink,
    Layers,
    Play,
    Edit3
} from 'lucide-react';
import type { SubService, Subcategory } from "../../../interfaces/interfaces";

interface Service {
    id: string;
    serviceName: string;
    description: string;
    subcategories: Subcategory[];
}

interface VerificationData {
    service: {
        id: string;
        name: string;
    };
    subcategories: Array<{
        id: string;
        name: string;
        subServices: Array<{
            id: string;
            name: string;
        }>;
    }>;
}

interface DocumentUpload {
    file: File | null;
    preview: string | null;
    url: string | null;
    type?: string | null;
}

const NIGERIAN_ID_TYPES = [
    { value: "nin", label: "National Identity Number (NIN) Slip/Card" },
    { value: "drivers_license", label: "FRSC Driver's License" },
    { value: "voters_card", label: "Permanent Voter's Card (PVC)" },
    { value: "international_passport", label: "Nigerian International Passport" },
];

// Helper to extract YouTube video ID
function extractYouTubeId(url: string): string | null {
    if (!url) return null;
    const regExp = /(?:youtu\.be\/|youtube\.com\/(?:embed\/|v\/|watch\?v=|watch\?.+&v=|shorts\/))([\w-]{11})/;
    const match = url.match(regExp);
    return match && match[1].length === 11 ? match[1] : null;
}

export default function UploadWorkProofPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { user } = useAuth();

    // Services state
    const [services, setServices] = useState<Service[]>([]);
    const [loadingServices, setLoadingServices] = useState(true);

    // Form State
    const [videoUrl, setVideoUrl] = useState('');
    const [selectedIdType, setSelectedIdType] = useState('nin');
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
    const [isExtractingDate, setIsExtractingDate] = useState(false);

    // Expiry dates
    const [govIdExpiryDate, setGovIdExpiryDate] = useState('');
    const [passportExpiryDate, setPassportExpiryDate] = useState('');
    const [utilityBillDate, setUtilityBillDate] = useState('');

    // Document uploads
    const [governmentId, setGovernmentId] = useState<DocumentUpload>({
        file: null,
        preview: null,
        url: null,
        type: null,
    });
    const [passport, setPassport] = useState<DocumentUpload>({
        file: null,
        preview: null,
        url: null,
        type: null,
    });
    const [utilityBill, setUtilityBill] = useState<DocumentUpload>({
        file: null,
        preview: null,
        url: null,
        type: null,
    });

    // Preview lightbox modal state
    const [previewModalUrl, setPreviewModalUrl] = useState<string | null>(null);

    // Drag-over states
    const [isDraggingGovId, setIsDraggingGovId] = useState(false);
    const [isDraggingPassport, setIsDraggingPassport] = useState(false);
    const [isDraggingUtility, setIsDraggingUtility] = useState(false);

    const [selectedServiceData, setSelectedServiceData] = useState<{
        service: Service | null;
        subcategories: Subcategory[];
        subServices: SubService[];
    }>({
        service: null,
        subcategories: [],
        subServices: [],
    });

    const [userData, setUserData] = useState<{
        userId: string;
        name: string;
        phoneNumber: string;
    } | null>(null);

    // Fetch services from Firebase
    useEffect(() => {
        fetchServices();
    }, []);

    const fetchServices = async () => {
        try {
            const querySnapshot = await getDocs(collection(db, 'services-catalog'));
            const servicesData: Service[] = [];

            querySnapshot.forEach((doc) => {
                servicesData.push({ id: doc.id, ...doc.data() } as Service);
            });

            setServices(servicesData);
        } catch (error) {
            console.error('Error fetching services:', error);
            toast.error('Failed to load services catalog');
        } finally {
            setLoadingServices(false);
        }
    };

    // Get selected data from URL params
    useEffect(() => {
        if (loadingServices || services.length === 0) return;

        const serviceId = searchParams.get('service');
        const subcategoryIds = searchParams.get('subcategories')?.split(',') || [];
        const subServiceIds = searchParams.get('subservices')?.split(',') || [];

        if (!serviceId) {
            toast.error('No service selected. Please pick your trades first.');
            navigate('/service-provider/service-verification/select-services');
            return;
        }

        const service = services.find((s) => s.id === serviceId);

        if (!service) {
            toast.error('Invalid service selected. Redirecting...');
            navigate('/service-provider/service-verification/select-services');
            return;
        }

        const subcategories = service.subcategories.filter((sub) =>
            subcategoryIds.includes(sub.id)
        );

        const subServices = subcategories.flatMap((sub) =>
            sub.subServices.filter((ss) => subServiceIds.includes(ss.id))
        );

        setSelectedServiceData({
            service,
            subcategories,
            subServices,
        });

        fetchUserData();
    }, [searchParams, navigate, services, loadingServices]);

    // Fetch user profile from Firestore
    const fetchUserData = async () => {
        if (!user) return;

        try {
            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists()) {
                const data = userDoc.data();
                setUserData({
                    userId: user.uid,
                    name: `${data.firstName || ''} ${data.lastName || ''}`.trim() || user.displayName || 'Service Provider',
                    phoneNumber: data.phoneNumber || user.phoneNumber || '',
                });
            } else {
                setUserData({
                    userId: user.uid,
                    name: user.displayName || 'Service Provider',
                    phoneNumber: user.phoneNumber || '',
                });
            }
        } catch (error) {
            console.error('Error fetching user data:', error);
        }
    };

    // Process file selection with OCR
    const processUploadedFile = async (
        file: File,
        setDocument: React.Dispatch<React.SetStateAction<DocumentUpload>>,
        documentType: 'govId' | 'passport' | 'utility'
    ) => {
        const parsedFile = documentFile.safeParse(file);
        if (!parsedFile.success) {
            toast.error(parsedFile.error.issues[0].message);
            return;
        }

        if (file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setDocument({
                    file,
                    preview: reader.result as string,
                    url: null,
                    type: null,
                });
            };
            reader.readAsDataURL(file);

            // Trigger OCR for Government ID
            if (documentType === 'govId') {
                await performOCR(file, setGovIdExpiryDate, setIsExtractingDate, toast);
            }
        } else {
            setDocument({
                file,
                preview: null,
                url: null,
                type: 'pdf',
            });
            toast.info('PDF document uploaded. Please enter date manually if required.');
        }
    };

    // Handle normal file input change
    const handleFileChange = async (
        e: React.ChangeEvent<HTMLInputElement>,
        setDocument: React.Dispatch<React.SetStateAction<DocumentUpload>>,
        documentType: 'govId' | 'passport' | 'utility'
    ) => {
        const file = e.target.files?.[0];
        if (!file) return;
        await processUploadedFile(file, setDocument, documentType);
    };

    // Handle Drag & Drop
    const handleDrop = async (
        e: React.DragEvent<HTMLDivElement>,
        setDocument: React.Dispatch<React.SetStateAction<DocumentUpload>>,
        documentType: 'govId' | 'passport' | 'utility',
        setDragState: (state: boolean) => void
    ) => {
        e.preventDefault();
        e.stopPropagation();
        setDragState(false);

        const file = e.dataTransfer.files?.[0];
        if (file) {
            await processUploadedFile(file, setDocument, documentType);
        }
    };

    // Remove file
    const handleRemoveFile = (
        setDocument: React.Dispatch<React.SetStateAction<DocumentUpload>>,
        documentType: 'govId' | 'passport' | 'utility'
    ) => {
        setDocument({
            file: null,
            preview: null,
            url: null,
            type: null,
        });

        if (documentType === 'govId') {
            setGovIdExpiryDate('');
            const input = document.getElementById('gov-id') as HTMLInputElement;
            if (input) input.value = '';
        } else if (documentType === 'passport') {
            setPassportExpiryDate('');
            const input = document.getElementById('passport') as HTMLInputElement;
            if (input) input.value = '';
        } else if (documentType === 'utility') {
            setUtilityBillDate('');
            const input = document.getElementById('utility-bill') as HTMLInputElement;
            if (input) input.value = '';
        }
    };

    // Upload file to Firebase Storage
    const uploadFileToStorage = async (file: File, path: string): Promise<string> => {
        try {
            const storageRef = ref(storage, path);
            const metadata = {
                contentType: file.type,
                customMetadata: {
                    uploadedBy: userData?.userId || 'unknown',
                },
            };

            const snapshot = await uploadBytes(storageRef, file, metadata);
            const downloadURL = await getDownloadURL(snapshot.ref);
            return downloadURL;
        } catch (error) {
            console.error('Storage upload error:', error);
            throw error;
        }
    };

    // Prepare structured verification data
    const prepareVerificationData = (): VerificationData => {
        if (!selectedServiceData.service) {
            throw new Error('No service selected');
        }

        const subcategoriesWithServices = selectedServiceData.subcategories
            .map((subcategory) => {
                const subServicesForCategory = subcategory.subServices.filter((ss) =>
                    selectedServiceData.subServices.some((selected) => selected.id === ss.id)
                );

                return {
                    id: subcategory.id,
                    name: subcategory.name,
                    subServices: subServicesForCategory.map((ss) => ({
                        id: ss.id,
                        name: ss.name,
                    })),
                };
            })
            .filter((sub) => sub.subServices.length > 0);

        return {
            service: {
                id: selectedServiceData.service.id,
                name: selectedServiceData.service.serviceName,
            },
            subcategories: subcategoriesWithServices,
        };
    };

    // Validate all form fields
    const validateForm = (): boolean => {
        const parsed = workProofSchema.safeParse({
            videoUrl,
            selectedIdType,
            governmentIdFile: governmentId.file,
            govIdExpiryDate,
            passportFile: passport.file,
            utilityBillFile: utilityBill.file,
            utilityBillDate,
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return false;
        }
        return true;
    };

    // Handle final submission
    const handleContinue = async () => {
        if (!validateForm()) return;

        if (!userData) {
            toast.error('Provider session data not ready. Please refresh.');
            return;
        }
        if (!verifiedPhone) {
            toast.error("Verify your phone number first.");
            return;
        }

        setIsSubmitting(true);

        try {
            const verificationData = prepareVerificationData();
            const timestamp = Date.now();

            toast.info('Encrypting and uploading verification documents...');

            const [govIdUrl, passportUrl, utilityBillUrl] = await Promise.all([
                governmentId.file
                    ? uploadFileToStorage(
                          governmentId.file,
                          `verification/${userData.userId}/government_id_${timestamp}`
                      )
                    : Promise.resolve(''),
                passport.file
                    ? uploadFileToStorage(
                          passport.file,
                          `verification/${userData.userId}/passport_${timestamp}`
                      )
                    : Promise.resolve(''),
                utilityBill.file
                    ? uploadFileToStorage(
                          utilityBill.file,
                          `verification/${userData.userId}/utility_bill_${timestamp}`
                      )
                    : Promise.resolve(''),
            ]);

            toast.info('Registering verification application...');

            // Add to verification collection
            await addDoc(collection(db, 'verification'), {
                userId: userData.userId,
                userName: userData.name,
                phoneNumber: verifiedPhone,
                service: verificationData.service,
                subcategories: verificationData.subcategories,
                videoUrl: videoUrl.trim(),
                documents: {
                    governmentId: {
                        type: selectedIdType,
                        url: govIdUrl,
                        expiryDate: govIdExpiryDate,
                        status: 'pending',
                    },
                    passport: {
                        url: passportUrl,
                        expiryDate: passportExpiryDate || null,
                        status: 'pending',
                    },
                    utilityBill: {
                        url: utilityBillUrl,
                        issueDate: utilityBillDate,
                        status: 'pending',
                    },
                },
                status: 'pending',
                submittedAt: new Date(),
                reviewedAt: null,
                reviewedBy: null,
                rejectionReason: null,
            });

            // Update provider services state
            const servicesDocRef = doc(db, 'services', userData.userId);
            const servicesDoc = await getDoc(servicesDocRef);

            if (servicesDoc.exists()) {
                await updateDoc(servicesDocRef, {
                    verifying: true,
                    updatedAt: new Date(),
                });
            } else {
                await setDoc(servicesDocRef, {
                    userId: userData.userId,
                    verified: false,
                    verifying: true,
                    verifiedServices: [],
                    amountEarned: 0,
                    upcomingBookingsCount: 0,
                    completedBookingsCount: 0,
                    incomingBookings: [],
                    upcomingBookings: [],
                    createdAt: new Date(),
                    updatedAt: new Date(),
                });
            }

            toast.success('Application submitted! Compliance team will review within 24 hours.');
            navigate('/service-provider');
        } catch (error: any) {
            console.error('Error submitting verification:', error);
            toast.error(error.message || 'Failed to submit verification request. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    // YouTube ID for live preview
    const ytVideoId = useMemo(() => extractYouTubeId(videoUrl), [videoUrl]);

    // Validation checklist tracking
    const checklist = useMemo(() => {
        return {
            hasVideo: Boolean(ytVideoId),
            hasGovId: Boolean(governmentId.file),
            hasGovIdExpiry: Boolean(govIdExpiryDate),
            hasPassport: Boolean(passport.file),
            hasUtility: Boolean(utilityBill.file),
            hasUtilityDate: Boolean(utilityBillDate),
            hasPhone: Boolean(verifiedPhone),
        };
    }, [ytVideoId, governmentId.file, govIdExpiryDate, passport.file, utilityBill.file, utilityBillDate, verifiedPhone]);

    const completedItemsCount = Object.values(checklist).filter(Boolean).length;
    const totalItems = Object.keys(checklist).length;
    const isFormFullyReady = completedItemsCount === totalItems;

    // Loading state
    if (loadingServices) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[70vh] gap-4">
                <BrandLoader size="lg" message="Loading Verification Workspace..." />
                <p className="text-xs text-gray-400">Verifying secure document gateway</p>
            </div>
        );
    }

    return (
        <div className="py-4 pb-28 px-3 sm:px-6 md:px-8 max-w-7xl mx-auto">
            {/* Breadcrumb Navigation */}
            <div className="mb-4">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink
                                href="/service-provider"
                                className="text-gray-500 hover:text-gray-900 transition-colors"
                            >
                                Provider Dashboard
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink
                                href={`/service-provider/service-verification/select-services?${searchParams.toString()}`}
                                className="text-gray-500 hover:text-gray-900 transition-colors"
                            >
                                Step 1: Select Trades
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage className="text-amber-800 font-bold bg-amber-100/70 px-2.5 py-0.5 rounded-md">
                                Step 2: Proof & KYC
                            </BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            {/* Stepper Header */}
            <VerificationStepper
                currentStep={2}
                title="Proof of Work & Identity Verification"
                subtitle="Upload your hands-on demonstration video and government credentials. Verified partners receive high-priority search ranking and automatic escrow disbursements."
            />

            {/* Selected Trade Summary Capsule */}
            {selectedServiceData.service && (
                <div className="bg-gradient-to-r from-amber-500/10 via-amber-500/5 to-white border border-amber-300/80 rounded-2xl p-5 mb-8 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-2xs">
                    <div className="text-start">
                        <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-bold uppercase tracking-wider text-amber-900 bg-amber-200/60 px-2 py-0.5 rounded-md">
                                Applying For Trade
                            </span>
                            <span className="text-xs text-gray-500">
                                {selectedServiceData.subcategories.length} Specializations &bull; {selectedServiceData.subServices.length} Deliverables
                            </span>
                        </div>

                        <h3 className="text-lg font-extrabold text-gray-950">
                            {selectedServiceData.service.serviceName}
                        </h3>

                        <div className="flex flex-wrap gap-1.5 mt-2">
                            {selectedServiceData.subServices.slice(0, 6).map((ss) => (
                                <span
                                    key={ss.id}
                                    className="text-[11px] bg-white text-gray-700 font-medium px-2.5 py-0.5 rounded-full border border-amber-200 shadow-2xs"
                                >
                                    {ss.name}
                                </span>
                            ))}
                            {selectedServiceData.subServices.length > 6 && (
                                <span className="text-[11px] bg-amber-100 text-amber-900 font-bold px-2 py-0.5 rounded-full border border-amber-300">
                                    +{selectedServiceData.subServices.length - 6} more
                                </span>
                            )}
                        </div>
                    </div>

                    <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() =>
                            navigate(`/service-provider/service-verification/select-services?${searchParams.toString()}`)
                        }
                        className="self-start md:self-center bg-white hover:bg-amber-50 text-gray-900 font-bold border-amber-300 rounded-xl px-4 text-xs flex items-center gap-1.5 shadow-2xs cursor-pointer shrink-0"
                    >
                        <Edit3 className="w-3.5 h-3.5 text-amber-700" />
                        <span>Edit Trades</span>
                    </Button>
                </div>
            )}

            {/* Main Form Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: Form Fields */}
                <div className="lg:col-span-8 space-y-8">
                    <PhoneVerificationCard onVerifiedChange={setVerifiedPhone} disabled={isSubmitting} />

                    {/* SECTION 1: WORK PROOF VIDEO */}
                    <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-xs text-start">
                        <div className="flex items-start justify-between gap-4 mb-4">
                            <div>
                                <div className="flex items-center gap-2">
                                    <div className="w-7 h-7 rounded-lg bg-red-100 text-red-600 flex items-center justify-center font-bold">
                                        <Video className="w-4 h-4" />
                                    </div>
                                    <h2 className="text-base sm:text-lg font-bold text-gray-900">
                                        1. Hands-On Demonstration Video
                                    </h2>
                                </div>
                                <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-xl">
                                    Share a YouTube link showing you executing your trade, your work equipment, or past completed client projects.
                                </p>
                            </div>

                            <a
                                href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
                                target="_blank"
                                rel="noreferrer"
                                className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-amber-800 hover:text-amber-950 bg-amber-50 hover:bg-amber-100/70 border border-amber-200 px-3 py-1.5 rounded-lg transition-colors shrink-0"
                            >
                                <Play className="w-3 h-3 text-amber-700 fill-amber-700" />
                                <span>Sample Video</span>
                            </a>
                        </div>

                        {/* Input Field */}
                        <div className="space-y-3">
                            <Label htmlFor="video-url" className="text-xs font-bold text-gray-700 block">
                                YouTube Video URL <span className="text-red-500">*</span>
                            </Label>

                            <div className="relative">
                                <Input
                                    id="video-url"
                                    type="url"
                                    placeholder="https://www.youtube.com/watch?v=... or https://youtu.be/..."
                                    value={videoUrl}
                                    onChange={(e) => setVideoUrl(e.target.value)}
                                    disabled={isSubmitting}
                                    className="pr-10 text-xs sm:text-sm h-11 bg-gray-50/50 border-gray-200 rounded-xl focus:bg-white"
                                />
                                {ytVideoId ? (
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-600">
                                        <CheckCircle2 className="w-5 h-5" />
                                    </span>
                                ) : videoUrl ? (
                                    <span className="absolute right-3 top-1/2 -translate-y-1/2 text-amber-500">
                                        <AlertCircle className="w-5 h-5" />
                                    </span>
                                ) : null}
                            </div>

                            <div className="flex flex-wrap items-center justify-between text-[11px] text-gray-500 gap-2">
                                <span>Accepted: Standard YouTube links, Shorts, or Unlisted portfolio links</span>
                                {ytVideoId && (
                                    <span className="text-emerald-700 font-bold inline-flex items-center gap-1">
                                        <Check className="w-3.5 h-3.5" />
                                        Valid YouTube Link Detected
                                    </span>
                                )}
                            </div>
                        </div>

                        {/* Live YouTube Preview Card */}
                        {ytVideoId && (
                            <div className="mt-5 rounded-xl border border-gray-200 overflow-hidden bg-gray-950 text-white shadow-xs">
                                <div className="aspect-video w-full relative group">
                                    <iframe
                                        className="w-full h-full"
                                        src={`https://www.youtube.com/embed/${ytVideoId}?rel=0`}
                                        title="Work Demonstration Video"
                                        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                        allowFullScreen
                                    />
                                </div>
                                <div className="p-3 bg-gray-900 text-xs flex items-center justify-between">
                                    <span className="text-gray-300 font-medium">Video Preview Connected</span>
                                    <span className="text-emerald-400 font-bold flex items-center gap-1 text-[11px]">
                                        <ShieldCheck className="w-3.5 h-3.5" />
                                        Ready for Review
                                    </span>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* SECTION 2: GOVERNMENT ISSUED IDENTIFICATION */}
                    <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-xs text-start">
                        <div className="mb-5">
                            <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                                    <ShieldCheck className="w-4 h-4" />
                                </div>
                                <h2 className="text-base sm:text-lg font-bold text-gray-900">
                                    2. Government-Issued Identification
                                </h2>
                            </div>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                Upload a valid Nigerian government-issued ID card or slip. Our smart OCR will extract your expiry date automatically.
                            </p>
                        </div>

                        <div className="space-y-5">
                            {/* ID Type Dropdown */}
                            <div>
                                <Label htmlFor="id-type" className="text-xs font-bold text-gray-700 block mb-1.5">
                                    Document Type <span className="text-red-500">*</span>
                                </Label>
                                <Select
                                    value={selectedIdType}
                                    onValueChange={setSelectedIdType}
                                    disabled={isSubmitting}
                                >
                                    <SelectTrigger id="id-type" className="w-full h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200">
                                        <SelectValue placeholder="Select ID Type" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {NIGERIAN_ID_TYPES.map((type) => (
                                            <SelectItem key={type.value} value={type.value}>
                                                {type.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            {/* Drag and Drop Zone */}
                            {!governmentId.file ? (
                                <div
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setIsDraggingGovId(true);
                                    }}
                                    onDragLeave={() => setIsDraggingGovId(false)}
                                    onDrop={(e) =>
                                        handleDrop(e, setGovernmentId, 'govId', setIsDraggingGovId)
                                    }
                                    onClick={() => document.getElementById('gov-id')?.click()}
                                    className={`relative border-2 border-dashed rounded-2xl p-7 text-center cursor-pointer transition-all duration-200 flex flex-col items-center justify-center gap-3 ${
                                        isDraggingGovId
                                            ? 'border-amber-500 bg-amber-50/70 scale-[0.99]'
                                            : 'border-gray-200 hover:border-amber-400 bg-gray-50/60 hover:bg-amber-50/30'
                                    }`}
                                >
                                    <div className="w-12 h-12 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-amber-700">
                                        <UploadCloud className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <p className="text-xs sm:text-sm font-bold text-gray-900">
                                            Click to browse or drag and drop your ID
                                        </p>
                                        <p className="text-[11px] text-gray-500 mt-1">
                                            Supported: High-resolution JPG, PNG or PDF (Max 5MB)
                                        </p>
                                    </div>
                                    <input
                                        id="gov-id"
                                        type="file"
                                        accept="image/jpeg,image/jpg,image/png,application/pdf"
                                        onChange={(e) => handleFileChange(e, setGovernmentId, 'govId')}
                                        className="hidden"
                                        disabled={isSubmitting || isExtractingDate}
                                    />
                                </div>
                            ) : (
                                <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                                    <div className="flex items-center gap-3 min-w-0">
                                        {governmentId.preview ? (
                                            <img
                                                src={governmentId.preview}
                                                alt="ID Preview"
                                                className="w-14 h-14 rounded-lg object-cover border border-gray-200 shadow-2xs shrink-0"
                                            />
                                        ) : (
                                            <div className="w-14 h-14 rounded-lg bg-red-100 text-red-600 flex items-center justify-center font-bold text-xs shrink-0 border border-red-200">
                                                <FileText className="w-6 h-6" />
                                            </div>
                                        )}
                                        <div className="min-w-0 text-start">
                                            <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                                {governmentId.file.name}
                                            </p>
                                            <p className="text-[11px] text-gray-500">
                                                {(governmentId.file.size / (1024 * 1024)).toFixed(2)} MB &bull; Uploaded
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2 self-end sm:self-center">
                                        {governmentId.preview && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setPreviewModalUrl(governmentId.preview)}
                                                className="text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                                            >
                                                <Eye className="w-3.5 h-3.5 mr-1" />
                                                View
                                            </Button>
                                        )}
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            size="sm"
                                            onClick={() => handleRemoveFile(setGovernmentId, 'govId')}
                                            disabled={isSubmitting}
                                            className="text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                                        >
                                            <Trash2 className="w-3.5 h-3.5 mr-1" />
                                            Remove
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {/* Expiry Date with OCR Badge */}
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <Label htmlFor="gov-id-expiry" className="text-xs font-bold text-gray-700">
                                        ID Expiry Date <span className="text-red-500">*</span>
                                    </Label>

                                    {isExtractingDate ? (
                                        <span className="text-[11px] font-bold text-amber-700 bg-amber-100/70 border border-amber-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                                            <Sparkles className="w-3 h-3 animate-spin text-amber-600" />
                                            AI Extracting from document...
                                        </span>
                                    ) : govIdExpiryDate ? (
                                        <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100/70 border border-emerald-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                                            <Check className="w-3 h-3" />
                                            Auto-Verified Date
                                        </span>
                                    ) : null}
                                </div>

                                <Input
                                    id="gov-id-expiry"
                                    type="date"
                                    value={govIdExpiryDate}
                                    onChange={(e) => setGovIdExpiryDate(e.target.value)}
                                    disabled={isSubmitting || isExtractingDate}
                                    min={new Date().toISOString().split('T')[0]}
                                    className="h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200 focus:bg-white"
                                />
                                <p className="text-[11px] text-gray-500 mt-1">
                                    Ensure the document expiry date is accurately recorded.
                                </p>
                            </div>
                        </div>
                    </div>

                    {/* SECTION 3: PASSPORT PHOTOGRAPH */}
                    <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-xs text-start">
                        <div className="mb-5">
                            <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center font-bold">
                                    <CheckCircle2 className="w-4 h-4" />
                                </div>
                                <h2 className="text-base sm:text-lg font-bold text-gray-900">
                                    3. Passport Photograph (Clear Headshot)
                                </h2>
                            </div>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                Upload a recent passport-sized photograph. Plain light background, good lighting, and no hats or sunglasses.
                            </p>
                        </div>

                        {!passport.file ? (
                            <div
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setIsDraggingPassport(true);
                                }}
                                onDragLeave={() => setIsDraggingPassport(false)}
                                onDrop={(e) =>
                                    handleDrop(e, setPassport, 'passport', setIsDraggingPassport)
                                }
                                onClick={() => document.getElementById('passport')?.click()}
                                className={`border-2 border-dashed rounded-2xl p-7 text-center cursor-pointer transition-all duration-200 flex flex-col items-center justify-center gap-3 ${
                                    isDraggingPassport
                                        ? 'border-amber-500 bg-amber-50/70 scale-[0.99]'
                                        : 'border-gray-200 hover:border-amber-400 bg-gray-50/60 hover:bg-amber-50/30'
                                }`}
                            >
                                <div className="w-12 h-12 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-amber-700">
                                    <UploadCloud className="w-6 h-6" />
                                </div>
                                <div>
                                    <p className="text-xs sm:text-sm font-bold text-gray-900">
                                        Upload your passport photograph
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-1">
                                        High-resolution JPG or PNG (Max 5MB)
                                    </p>
                                </div>
                                <input
                                    id="passport"
                                    type="file"
                                    accept="image/jpeg,image/jpg,image/png"
                                    onChange={(e) => handleFileChange(e, setPassport, 'passport')}
                                    className="hidden"
                                    disabled={isSubmitting}
                                />
                            </div>
                        ) : (
                            <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70 flex items-center justify-between gap-4">
                                <div className="flex items-center gap-3 min-w-0">
                                    {passport.preview && (
                                        <img
                                            src={passport.preview}
                                            alt="Passport"
                                            className="w-14 h-14 rounded-full object-cover border-2 border-amber-400 shadow-2xs shrink-0"
                                        />
                                    )}
                                    <div className="min-w-0">
                                        <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                            {passport.file.name}
                                        </p>
                                        <p className="text-[11px] text-emerald-700 font-bold">
                                            Photo Ready for Compliance
                                        </p>
                                    </div>
                                </div>

                                <Button
                                    type="button"
                                    variant="destructive"
                                    size="sm"
                                    onClick={() => handleRemoveFile(setPassport, 'passport')}
                                    disabled={isSubmitting}
                                    className="text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                                >
                                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                                    Change
                                </Button>
                            </div>
                        )}
                    </div>

                    {/* SECTION 4: PROOF OF ADDRESS (UTILITY BILL) */}
                    <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-xs text-start">
                        <div className="mb-5">
                            <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                                    <FileText className="w-4 h-4" />
                                </div>
                                <h2 className="text-base sm:text-lg font-bold text-gray-900">
                                    4. Proof of Address (Recent Utility Bill)
                                </h2>
                            </div>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                Upload a recent utility bill (Electricity/PHCN, Water, Waste, or Tenancy Agreement) issued within the last 90 days.
                            </p>
                        </div>

                        <div className="space-y-5">
                            {!utilityBill.file ? (
                                <div
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setIsDraggingUtility(true);
                                    }}
                                    onDragLeave={() => setIsDraggingUtility(false)}
                                    onDrop={(e) =>
                                        handleDrop(e, setUtilityBill, 'utility', setIsDraggingUtility)
                                    }
                                    onClick={() => document.getElementById('utility-bill')?.click()}
                                    className={`border-2 border-dashed rounded-2xl p-7 text-center cursor-pointer transition-all duration-200 flex flex-col items-center justify-center gap-3 ${
                                        isDraggingUtility
                                            ? 'border-amber-500 bg-amber-50/70 scale-[0.99]'
                                            : 'border-gray-200 hover:border-amber-400 bg-gray-50/60 hover:bg-amber-50/30'
                                    }`}
                                >
                                    <div className="w-12 h-12 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-amber-700">
                                        <UploadCloud className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <p className="text-xs sm:text-sm font-bold text-gray-900">
                                            Upload recent utility bill
                                        </p>
                                        <p className="text-[11px] text-gray-500 mt-1">
                                            Supported: JPG, PNG or PDF (Max 5MB)
                                        </p>
                                    </div>
                                    <input
                                        id="utility-bill"
                                        type="file"
                                        accept="image/jpeg,image/jpg,image/png,application/pdf"
                                        onChange={(e) => handleFileChange(e, setUtilityBill, 'utility')}
                                        className="hidden"
                                        disabled={isSubmitting}
                                    />
                                </div>
                            ) : (
                                <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70 flex items-center justify-between gap-4">
                                    <div className="flex items-center gap-3 min-w-0">
                                        {utilityBill.preview ? (
                                            <img
                                                src={utilityBill.preview}
                                                alt="Utility Preview"
                                                className="w-14 h-14 rounded-lg object-cover border border-gray-200 shadow-2xs shrink-0"
                                            />
                                        ) : (
                                            <div className="w-14 h-14 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold text-xs shrink-0 border border-purple-200">
                                                <FileText className="w-6 h-6" />
                                            </div>
                                        )}
                                        <div className="min-w-0">
                                            <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                                {utilityBill.file.name}
                                            </p>
                                            <p className="text-[11px] text-gray-500">
                                                {(utilityBill.file.size / (1024 * 1024)).toFixed(2)} MB &bull; Ready
                                            </p>
                                        </div>
                                    </div>

                                    <Button
                                        type="button"
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => handleRemoveFile(setUtilityBill, 'utility')}
                                        disabled={isSubmitting}
                                        className="text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                                    >
                                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                                        Remove
                                    </Button>
                                </div>
                            )}

                            {/* Issue Date */}
                            <div>
                                <Label htmlFor="utility-date" className="text-xs font-bold text-gray-700 block mb-1.5">
                                    Bill Issue Date <span className="text-red-500">*</span>
                                </Label>
                                <Input
                                    id="utility-date"
                                    type="date"
                                    value={utilityBillDate}
                                    onChange={(e) => setUtilityBillDate(e.target.value)}
                                    disabled={isSubmitting}
                                    max={new Date().toISOString().split('T')[0]}
                                    className="h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200 focus:bg-white"
                                />
                                <p className="text-[11px] text-gray-500 mt-1">
                                    Must not be older than 90 days from today.
                                </p>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Right Column: Sticky Verification Readiness Panel */}
                <div className="lg:col-span-4 sticky top-6 space-y-5">
                    {/* Readiness Checklist Card */}
                    <div className="bg-white rounded-2xl p-6 border border-gray-200/90 shadow-xs text-start">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
                            <h3 className="font-bold text-gray-900 text-base">
                                Verification Checklist
                            </h3>
                            <Badge
                                variant="outline"
                                className={`text-xs font-bold ${
                                    isFormFullyReady
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                        : 'bg-amber-50 text-amber-900 border-amber-300'
                                }`}
                            >
                                {completedItemsCount} of {totalItems} completed
                            </Badge>
                        </div>

                        {/* Checklist items */}
                        <div className="py-4 space-y-3 text-xs">
                            <div className="flex items-center gap-2.5">
                                {checklist.hasPhone ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasPhone ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Phone Number Verified
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasVideo ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasVideo ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    YouTube Demonstration Video
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasGovId ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasGovId ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Government Issued ID
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasGovIdExpiry ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasGovIdExpiry ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Valid ID Expiry Date
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasPassport ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasPassport ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Passport Photograph
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasUtility ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasUtility ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Proof of Address (Utility Bill)
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasUtilityDate ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasUtilityDate ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Bill Date Within 90 Days
                                </span>
                            </div>
                        </div>

                        {/* Submit Button */}
                        <div className="pt-2">
                            <Button
                                onClick={handleContinue}
                                disabled={isSubmitting || isExtractingDate || !isFormFullyReady}
                                className={`w-full py-5 rounded-xl font-bold text-sm shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                                    isFormFullyReady && !isSubmitting
                                        ? 'bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-extrabold ring-2 ring-amber-300/50'
                                        : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                                }`}
                            >
                                {isSubmitting ? (
                                    <span className="flex items-center gap-2">
                                        <Sparkles className="w-4 h-4 animate-spin text-gray-950" />
                                        Submitting Credentials...
                                    </span>
                                ) : isExtractingDate ? (
                                    'Scanning Documents...'
                                ) : (
                                    <span className="flex items-center gap-2">
                                        <ShieldCheck className="w-4 h-4" />
                                        Submit for Verification
                                    </span>
                                )}
                            </Button>

                            <p className="text-[11px] text-gray-400 text-center mt-2.5">
                                Fast-track turnaround: Approved within 2 to 24 hours.
                            </p>
                        </div>
                    </div>

                    {/* Trust & Data Protection Guarantee */}
                    <div className="p-5 rounded-2xl bg-gray-50 border border-gray-200/80 text-start space-y-2">
                        <div className="flex items-center gap-2 text-gray-900 font-bold text-xs">
                            <Lock className="w-4 h-4 text-emerald-600" />
                            <span>Privacy & Compliance Guarantee</span>
                        </div>
                        <p className="text-[11px] text-gray-500 leading-relaxed">
                            EazyBuka stores all documents with 256-bit bank encryption. Credentials are only used to verify your provider identity in full accordance with NDPR guidelines.
                        </p>
                    </div>
                </div>
            </div>

            {/* Image Preview Lightbox Modal */}
            <Dialog open={Boolean(previewModalUrl)} onOpenChange={() => setPreviewModalUrl(null)}>
                <DialogContent className="max-w-xl p-4 bg-white rounded-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-sm font-bold text-gray-900">
                            Document Preview
                        </DialogTitle>
                    </DialogHeader>
                    {previewModalUrl && (
                        <div className="mt-2 rounded-xl overflow-hidden max-h-[70vh] flex items-center justify-center bg-gray-100">
                            <img
                                src={previewModalUrl}
                                alt="Document Full Preview"
                                className="max-h-[70vh] w-auto object-contain"
                            />
                        </div>
                    )}
                </DialogContent>
            </Dialog>

            {/* Sticky Mobile Bottom Bar */}
            <div className="lg:hidden fixed bottom-0 left-0 right-0 p-3 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-lg z-40 flex items-center justify-between gap-3">
                <div className="text-start">
                    <p className="text-xs font-bold text-gray-900">
                        {completedItemsCount}/{totalItems} requirements
                    </p>
                    <p className="text-[11px] text-gray-500">
                        {isFormFullyReady ? 'Ready to submit' : 'Incomplete'}
                    </p>
                </div>

                <Button
                    onClick={handleContinue}
                    disabled={isSubmitting || isExtractingDate || !isFormFullyReady}
                    className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold px-5 py-2.5 rounded-xl text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                    {isSubmitting ? 'Submitting...' : 'Submit Credentials'}
                </Button>
            </div>
        </div>
    );
}