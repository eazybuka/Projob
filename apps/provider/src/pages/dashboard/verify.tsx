import React, { useState, useRef, useMemo } from 'react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import {
    ShieldCheck,
    UploadCloud,
    FileText,
    CheckCircle2,
    Lock,
    Sparkles,
    Trash2,
    Eye,
    Briefcase,
    ArrowRight,
    Award,
    Check,
    AlertCircle,
    Clock,
    Store,
    GraduationCap,
} from 'lucide-react';
import { useNavigate, useSearchParams } from "react-router-dom";
import { useKycStatus } from "@/hooks/use-kyc-status";
import { useAuth } from '@/context/auth-context';
import { db, storage } from '@/config/firebase';
import { collection, addDoc, doc, updateDoc, getDoc } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { toast } from "sonner";
import { z } from "zod";
import { documentFile, futureDate, notFutureDate, requiredFile } from "@/lib/validation";
import { SERVICES_ENABLED } from "@/lib/features";
import { PhoneVerificationCard } from "@/components/verification/phone-verification-card";

const verifySchema = z.object({
    idNumber: z
        .string()
        .trim()
        .min(4, "Please provide your ID Number.")
        .max(30, "ID Number must be at most 30 characters")
        .regex(/^[A-Za-z0-9 -]+$/, "ID Number can only contain letters, numbers and dashes"),
    govIdFile: requiredFile("Please upload your Government Identity document."),
    proofFile: requiredFile("Please upload your Proof of Address."),
    passportFile: requiredFile("Please upload your Passport Photograph."),
    // Dates are optional on this form, but must make sense when given.
    govIdExpiryDate: z.union([z.literal(""), futureDate("", "Government ID appears expired. Please upload an active ID document.")]),
    utilityBillDate: z.union([z.literal(""), notFutureDate("", "Utility bill issue date cannot be in the future.")]),
});
import { performOCR } from "@/lib/utils";
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";

const GOV_ID_TYPES = [
    { value: "nin", label: "National Identity Number (NIN)" },
    { value: "drivers_license", label: "Driver's License (FRSC)" },
    { value: "voters_card", label: "Permanent Voter's Card (PVC)" },
    { value: "passport", label: "International Passport" },
];

const ADDRESS_DOC_TYPES = [
    { value: "utility_bill", label: "Electricity / Utility Bill" },
    { value: "bank_statement", label: "Bank Account Statement" },
    { value: "rental_agreement", label: "Tenancy / Rental Agreement" },
    { value: "tax_receipt", label: "Local Council / Tax Receipt" },
];

interface UploadedDoc {
    file: File | null;
    preview: string | null;
}

export default function VerifyPage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const kycStatus = useKycStatus();
    const [searchParams] = useSearchParams();
    // Where to go after submitting, e.g. back into the field-expert application.
    const nextParam = searchParams.get("next");
    const next = nextParam && nextParam.startsWith("/") && !nextParam.startsWith("//") ? nextParam : "/dashboard";
    // KYC is done once: show the form only when there's nothing submitted, or it was rejected.
    const showForm = !kycStatus.loading && (kycStatus.kyc === "none" || kycStatus.kyc === "rejected");

    // Form State
    const [govIdType, setGovIdType] = useState<string>("nin");
    const [idNumber, setIdNumber] = useState<string>("");
    const [govIdExpiryDate, setGovIdExpiryDate] = useState<string>("");
    const [addressDocType, setAddressDocType] = useState<string>("utility_bill");
    const [utilityBillDate, setUtilityBillDate] = useState<string>("");

    // Documents
    const [govId, setGovId] = useState<UploadedDoc>({ file: null, preview: null });
    const [proofOfAddress, setProofOfAddress] = useState<UploadedDoc>({ file: null, preview: null });
    const [passportPhoto, setPassportPhoto] = useState<UploadedDoc>({ file: null, preview: null });

    // Status
    const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
    const [verifiedPhone, setVerifiedPhone] = useState<string | null>(null);
    const [isExtractingDate, setIsExtractingDate] = useState<boolean>(false);
    const [previewModalUrl, setPreviewModalUrl] = useState<string | null>(null);

    // Drag-over states
    const [isDraggingGovId, setIsDraggingGovId] = useState<boolean>(false);
    const [isDraggingAddress, setIsDraggingAddress] = useState<boolean>(false);
    const [isDraggingPassport, setIsDraggingPassport] = useState<boolean>(false);

    // Refs
    const govIdInputRef = useRef<HTMLInputElement>(null);
    const proofOfAddressInputRef = useRef<HTMLInputElement>(null);
    const passportPhotoInputRef = useRef<HTMLInputElement>(null);

    // Handle File Process
    const handleFileProcess = async (
        file: File,
        setter: React.Dispatch<React.SetStateAction<UploadedDoc>>,
        type: 'govId' | 'address' | 'passport'
    ) => {
        const parsedFile = documentFile.safeParse(file);
        if (!parsedFile.success) {
            toast.error(parsedFile.error.issues[0].message);
            return;
        }

        if (file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setter({ file, preview: reader.result as string });
            };
            reader.readAsDataURL(file);

            if (type === 'govId') {
                await performOCR(file, setGovIdExpiryDate, setIsExtractingDate, toast);
            }
        } else {
            setter({ file, preview: null });
            toast.info("PDF document uploaded.");
        }
    };

    // Remove File
    const handleRemoveFile = (
        setter: React.Dispatch<React.SetStateAction<UploadedDoc>>,
        type: 'govId' | 'address' | 'passport'
    ) => {
        setter({ file: null, preview: null });
        if (type === 'govId') {
            setGovIdExpiryDate("");
            if (govIdInputRef.current) govIdInputRef.current.value = "";
        } else if (type === 'address') {
            setUtilityBillDate("");
            if (proofOfAddressInputRef.current) proofOfAddressInputRef.current.value = "";
        } else {
            if (passportPhotoInputRef.current) passportPhotoInputRef.current.value = "";
        }
    };

    // Upload to Firebase Storage
    const uploadFile = async (file: File, path: string): Promise<string> => {
        const storageRef = ref(storage, path);
        const metadata = {
            contentType: file.type,
            customMetadata: { uploadedBy: user?.uid || 'unknown' },
        };
        const snapshot = await uploadBytes(storageRef, file, metadata);
        return getDownloadURL(snapshot.ref);
    };

    // Submit handler
    const handleSubmit = async () => {
        if (!user) {
            toast.error("Please sign in to submit verification documents.");
            return;
        }
        if (!verifiedPhone) {
            toast.error("Verify your phone number first.");
            return;
        }

        const parsed = verifySchema.safeParse({
            idNumber,
            govIdFile: govId.file,
            proofFile: proofOfAddress.file,
            passportFile: passportPhoto.file,
            govIdExpiryDate: govIdExpiryDate || "",
            utilityBillDate: utilityBillDate || "",
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return;
        }
        // The schema already required these; this narrows the types for the uploads below.
        if (!govId.file || !proofOfAddress.file || !passportPhoto.file) return;

        setIsSubmitting(true);

        try {
            const timestamp = Date.now();
            toast.info("Uploading and encrypting identity credentials...");

            const [govIdUrl, addressUrl, passportUrl] = await Promise.all([
                uploadFile(govId.file, `kyc/${user.uid}/gov_id_${timestamp}`),
                uploadFile(proofOfAddress.file, `kyc/${user.uid}/proof_of_address_${timestamp}`),
                uploadFile(passportPhoto.file, `kyc/${user.uid}/passport_${timestamp}`),
            ]);

            // Save to verification submissions
            await addDoc(collection(db, "verification"), {
                userId: user.uid,
                userName: user.displayName || "Provider",
                phoneNumber: verifiedPhone,
                type: "identity_kyc",
                idNumber: idNumber.trim(),
                govIdType,
                govIdExpiryDate: govIdExpiryDate || null,
                addressDocType,
                utilityBillDate: utilityBillDate || null,
                documents: {
                    governmentId: { url: govIdUrl, type: govIdType, status: "pending" },
                    proofOfAddress: { url: addressUrl, type: addressDocType, status: "pending" },
                    passport: { url: passportUrl, status: "pending" },
                },
                status: "pending",
                submittedAt: new Date(),
            });

            // Update user kyc status
            const userRef = doc(db, "users", user.uid);
            await updateDoc(userRef, {
                kycSubmitted: true,
                kycStatus: "pending",
                updatedAt: new Date(),
            });

            toast.success("Identity documents submitted successfully! Admin review takes 2-24 hours.");
            navigate(next);
        } catch (error: any) {
            console.error("KYC submission error:", error);
            toast.error(error.message || "Failed to submit identity documents. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    };

    // Checklist status
    const checklist = useMemo(() => {
        return {
            hasIdNumber: Boolean(idNumber.trim()),
            hasGovId: Boolean(govId.file),
            hasAddress: Boolean(proofOfAddress.file),
            hasPassport: Boolean(passportPhoto.file),
            hasPhone: Boolean(verifiedPhone),
        };
    }, [idNumber, govId.file, proofOfAddress.file, passportPhoto.file, verifiedPhone]);

    const completedCount = Object.values(checklist).filter(Boolean).length;
    const isFormReady = completedCount === Object.keys(checklist).length;

    return (
        <div className="py-4 pb-28 px-3 sm:px-6 md:px-8 max-w-7xl mx-auto">
            {/* Breadcrumb Navigation */}
            <div className="mb-4">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink
                                href="/dashboard"
                                className="text-gray-500 hover:text-gray-900 transition-colors"
                            >
                                Dashboard
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage className="text-amber-800 font-bold bg-amber-100/70 px-2.5 py-0.5 rounded-md">
                                Identity & KYC Verification
                            </BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            {/* Stepper Header banner */}
            <div className="w-full bg-white border border-gray-200/80 rounded-2xl p-6 sm:p-7 mb-8 shadow-xs text-start">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-gray-100">
                    <div>
                        <div className="flex items-center gap-2 mb-1.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 text-amber-900 border border-amber-300">
                                <Award className="w-3.5 h-3.5 text-amber-700" />
                                Official KYC Verification
                            </span>
                            <span className="text-xs text-emerald-700 font-medium bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                                Turnaround: ~2-24 Hours
                            </span>
                        </div>
                        <h1 className="text-2xl sm:text-3xl font-extrabold text-gray-950 tracking-tight">
                            Identity & Compliance Verification
                        </h1>
                        <p className="text-xs sm:text-sm text-gray-500 mt-1 max-w-2xl">
                            Verify your personal legal identity to unlock verified provider status, customer search discovery, and automated instant wallet withdrawals.
                        </p>
                    </div>

                    <div className="flex items-center gap-2 self-start md:self-center">
                        <div className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-50 rounded-xl border border-gray-200 text-xs font-semibold text-gray-700">
                            <Lock className="w-3.5 h-3.5 text-emerald-600" />
                            <span>256-Bit SSL Encrypted</span>
                        </div>
                    </div>
                </div>

                {/* Banner link to Service Provider Verification (paused for launch) */}
                {SERVICES_ENABLED && (
                <div className="mt-5 p-4 rounded-xl bg-gradient-to-r from-amber-500/10 via-yellow-500/5 to-white border border-amber-300/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-amber-100 text-amber-900 flex items-center justify-center shrink-0">
                            <Briefcase className="w-4.5 h-4.5" />
                        </div>
                        <div>
                            <h4 className="text-xs sm:text-sm font-bold text-gray-950">
                                Want to verify your service trade categories as well?
                            </h4>
                            <p className="text-[11px] text-gray-600">
                                Set up your skills catalog, demonstration video, and start taking booking requests.
                            </p>
                        </div>
                    </div>

                    <Button
                        type="button"
                        size="sm"
                        onClick={() => navigate('/service-provider/service-verification/select-services')}
                        className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-xs rounded-xl px-4 py-2 shrink-0 shadow-2xs cursor-pointer flex items-center gap-1.5"
                    >
                        <span>Verify Trade Services</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                    </Button>
                </div>
                )}
            </div>

            {kycStatus.kyc === "rejected" && (
                <div className="mb-6 p-4 rounded-2xl border border-rose-200 bg-rose-50 text-rose-900 text-sm flex items-start gap-3">
                    <AlertCircle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
                    <div>
                        <p className="font-bold">Your last identity check wasn't approved</p>
                        <p className="text-xs mt-0.5">
                            {kycStatus.rejectionNotes || "Please check your documents are clear and current, then submit again."}
                        </p>
                    </div>
                </div>
            )}

            {!kycStatus.loading && !showForm && (
                <KycStatusCard
                    state={kycStatus.kyc}
                    onExpert={() => navigate("/field-experts/service-verification")}
                    onStore={() => navigate("/marketplace/products")}
                    onDone={() => navigate(next)}
                />
            )}

            {/* Main Form Layout */}
            {showForm && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: Form Fields */}
                <div className="lg:col-span-8 space-y-8">
                    <PhoneVerificationCard onVerifiedChange={setVerifiedPhone} disabled={isSubmitting} />

                    {/* SECTION 1: GOVERNMENT IDENTITY */}
                    <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-xs text-start">
                        <div className="mb-5">
                            <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-blue-100 text-blue-700 flex items-center justify-center font-bold">
                                    <ShieldCheck className="w-4 h-4" />
                                </div>
                                <h2 className="text-base sm:text-lg font-bold text-gray-900">
                                    1. Government-Issued Identity Document
                                </h2>
                            </div>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                Choose your official ID type, enter your ID number, and upload a clear document image or PDF.
                            </p>
                        </div>

                        <div className="space-y-5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <Label className="text-xs font-bold text-gray-700 block mb-1.5">
                                        Document Type <span className="text-red-500">*</span>
                                    </Label>
                                    <Select value={govIdType} onValueChange={setGovIdType} disabled={isSubmitting}>
                                        <SelectTrigger className="w-full h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200">
                                            <SelectValue placeholder="Select Document Type" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {GOV_ID_TYPES.map((type) => (
                                                <SelectItem key={type.value} value={type.value}>
                                                    {type.label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div>
                                    <Label className="text-xs font-bold text-gray-700 block mb-1.5">
                                        ID Number <span className="text-red-500">*</span>
                                    </Label>
                                    <Input
                                        placeholder="e.g. 11-digit NIN or License Number"
                                        value={idNumber}
                                        onChange={(e) => setIdNumber(e.target.value)}
                                        disabled={isSubmitting}
                                        className="h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200"
                                    />
                                </div>
                            </div>

                            {/* Drag & Drop Zone */}
                            {!govId.file ? (
                                <div
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setIsDraggingGovId(true);
                                    }}
                                    onDragLeave={() => setIsDraggingGovId(false)}
                                    onDrop={(e) => {
                                        e.preventDefault();
                                        setIsDraggingGovId(false);
                                        const file = e.dataTransfer.files?.[0];
                                        if (file) handleFileProcess(file, setGovId, 'govId');
                                    }}
                                    onClick={() => govIdInputRef.current?.click()}
                                    className={`border-2 border-dashed rounded-2xl p-7 text-center cursor-pointer transition-all duration-200 flex flex-col items-center justify-center gap-3 ${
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
                                            Click to upload or drag & drop Government ID
                                        </p>
                                        <p className="text-[11px] text-gray-500 mt-1">
                                            Supported: High-resolution JPG, PNG or PDF (Max 5MB)
                                        </p>
                                    </div>
                                    <input
                                        ref={govIdInputRef}
                                        type="file"
                                        accept="image/jpeg,image/jpg,image/png,application/pdf"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) handleFileProcess(file, setGovId, 'govId');
                                        }}
                                        className="hidden"
                                        disabled={isSubmitting || isExtractingDate}
                                    />
                                </div>
                            ) : (
                                <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70 flex items-center justify-between gap-4">
                                    <div className="flex items-center gap-3 min-w-0">
                                        {govId.preview ? (
                                            <img
                                                src={govId.preview}
                                                alt="ID Preview"
                                                className="w-14 h-14 rounded-lg object-cover border border-gray-200 shadow-2xs shrink-0"
                                            />
                                        ) : (
                                            <div className="w-14 h-14 rounded-lg bg-blue-100 text-blue-600 flex items-center justify-center font-bold text-xs shrink-0 border border-blue-200">
                                                <FileText className="w-6 h-6" />
                                            </div>
                                        )}
                                        <div className="min-w-0">
                                            <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                                {govId.file.name}
                                            </p>
                                            <p className="text-[11px] text-gray-500">
                                                {(govId.file.size / (1024 * 1024)).toFixed(2)} MB &bull; Uploaded
                                            </p>
                                        </div>
                                    </div>

                                    <div className="flex items-center gap-2">
                                        {govId.preview && (
                                            <Button
                                                type="button"
                                                variant="outline"
                                                size="sm"
                                                onClick={() => setPreviewModalUrl(govId.preview)}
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
                                            onClick={() => handleRemoveFile(setGovId, 'govId')}
                                            disabled={isSubmitting}
                                            className="text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                                        >
                                            <Trash2 className="w-3.5 h-3.5 mr-1" />
                                            Remove
                                        </Button>
                                    </div>
                                </div>
                            )}

                            {/* Expiry Date */}
                            <div>
                                <div className="flex items-center justify-between mb-1.5">
                                    <Label className="text-xs font-bold text-gray-700">
                                        Document Expiry Date (Optional)
                                    </Label>
                                    {isExtractingDate && (
                                        <span className="text-[11px] font-bold text-amber-700 bg-amber-100/70 border border-amber-300 px-2 py-0.5 rounded-md flex items-center gap-1">
                                            <Sparkles className="w-3 h-3 animate-spin text-amber-600" />
                                            AI Extracting Date...
                                        </span>
                                    )}
                                </div>
                                <Input
                                    type="date"
                                    value={govIdExpiryDate}
                                    onChange={(e) => setGovIdExpiryDate(e.target.value)}
                                    disabled={isSubmitting || isExtractingDate}
                                    className="h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200"
                                />
                            </div>
                        </div>
                    </div>

                    {/* SECTION 2: PROOF OF ADDRESS */}
                    <div className="bg-white rounded-2xl p-6 sm:p-7 border border-gray-200/90 shadow-xs text-start">
                        <div className="mb-5">
                            <div className="flex items-center gap-2">
                                <div className="w-7 h-7 rounded-lg bg-purple-100 text-purple-700 flex items-center justify-center font-bold">
                                    <FileText className="w-4 h-4" />
                                </div>
                                <h2 className="text-base sm:text-lg font-bold text-gray-900">
                                    2. Proof of Address
                                </h2>
                            </div>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                Upload a recent utility bill or bank statement (issued within the last 90 days).
                            </p>
                        </div>

                        <div className="space-y-5">
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div>
                                    <Label className="text-xs font-bold text-gray-700 block mb-1.5">
                                        Address Proof Type <span className="text-red-500">*</span>
                                    </Label>
                                    <Select value={addressDocType} onValueChange={setAddressDocType} disabled={isSubmitting}>
                                        <SelectTrigger className="w-full h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200">
                                            <SelectValue placeholder="Select Document Type" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            {ADDRESS_DOC_TYPES.map((type) => (
                                                <SelectItem key={type.value} value={type.value}>
                                                    {type.label}
                                                </SelectItem>
                                            ))}
                                        </SelectContent>
                                    </Select>
                                </div>

                                <div>
                                    <Label className="text-xs font-bold text-gray-700 block mb-1.5">
                                        Document Issue Date
                                    </Label>
                                    <Input
                                        type="date"
                                        value={utilityBillDate}
                                        onChange={(e) => setUtilityBillDate(e.target.value)}
                                        disabled={isSubmitting}
                                        max={new Date().toISOString().split('T')[0]}
                                        className="h-11 bg-gray-50/50 rounded-xl text-xs sm:text-sm border-gray-200"
                                    />
                                </div>
                            </div>

                            {!proofOfAddress.file ? (
                                <div
                                    onDragOver={(e) => {
                                        e.preventDefault();
                                        setIsDraggingAddress(true);
                                    }}
                                    onDragLeave={() => setIsDraggingAddress(false)}
                                    onDrop={(e) => {
                                        e.preventDefault();
                                        setIsDraggingAddress(false);
                                        const file = e.dataTransfer.files?.[0];
                                        if (file) handleFileProcess(file, setProofOfAddress, 'address');
                                    }}
                                    onClick={() => proofOfAddressInputRef.current?.click()}
                                    className={`border-2 border-dashed rounded-2xl p-7 text-center cursor-pointer transition-all duration-200 flex flex-col items-center justify-center gap-3 ${
                                        isDraggingAddress
                                            ? 'border-amber-500 bg-amber-50/70 scale-[0.99]'
                                            : 'border-gray-200 hover:border-amber-400 bg-gray-50/60 hover:bg-amber-50/30'
                                    }`}
                                >
                                    <div className="w-12 h-12 rounded-full bg-white border border-gray-200 shadow-2xs flex items-center justify-center text-amber-700">
                                        <UploadCloud className="w-6 h-6" />
                                    </div>
                                    <div>
                                        <p className="text-xs sm:text-sm font-bold text-gray-900">
                                            Upload Proof of Address Document
                                        </p>
                                        <p className="text-[11px] text-gray-500 mt-1">
                                            Supported: High-resolution JPG, PNG or PDF (Max 5MB)
                                        </p>
                                    </div>
                                    <input
                                        ref={proofOfAddressInputRef}
                                        type="file"
                                        accept="image/jpeg,image/jpg,image/png,application/pdf"
                                        onChange={(e) => {
                                            const file = e.target.files?.[0];
                                            if (file) handleFileProcess(file, setProofOfAddress, 'address');
                                        }}
                                        className="hidden"
                                        disabled={isSubmitting}
                                    />
                                </div>
                            ) : (
                                <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70 flex items-center justify-between gap-4">
                                    <div className="flex items-center gap-3 min-w-0">
                                        {proofOfAddress.preview ? (
                                            <img
                                                src={proofOfAddress.preview}
                                                alt="Address Proof Preview"
                                                className="w-14 h-14 rounded-lg object-cover border border-gray-200 shadow-2xs shrink-0"
                                            />
                                        ) : (
                                            <div className="w-14 h-14 rounded-lg bg-purple-100 text-purple-600 flex items-center justify-center font-bold text-xs shrink-0 border border-purple-200">
                                                <FileText className="w-6 h-6" />
                                            </div>
                                        )}
                                        <div className="min-w-0">
                                            <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                                {proofOfAddress.file.name}
                                            </p>
                                            <p className="text-[11px] text-gray-500">
                                                {(proofOfAddress.file.size / (1024 * 1024)).toFixed(2)} MB &bull; Uploaded
                                            </p>
                                        </div>
                                    </div>

                                    <Button
                                        type="button"
                                        variant="destructive"
                                        size="sm"
                                        onClick={() => handleRemoveFile(setProofOfAddress, 'address')}
                                        disabled={isSubmitting}
                                        className="text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                                    >
                                        <Trash2 className="w-3.5 h-3.5 mr-1" />
                                        Remove
                                    </Button>
                                </div>
                            )}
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
                                    3. Passport Photograph
                                </h2>
                            </div>
                            <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                Clear, recent face photograph with plain white or light background.
                            </p>
                        </div>

                        {!passportPhoto.file ? (
                            <div
                                onDragOver={(e) => {
                                    e.preventDefault();
                                    setIsDraggingPassport(true);
                                }}
                                onDragLeave={() => setIsDraggingPassport(false)}
                                onDrop={(e) => {
                                    e.preventDefault();
                                    setIsDraggingPassport(false);
                                    const file = e.dataTransfer.files?.[0];
                                    if (file) handleFileProcess(file, setPassportPhoto, 'passport');
                                }}
                                onClick={() => passportPhotoInputRef.current?.click()}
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
                                        Upload Passport Photograph
                                    </p>
                                    <p className="text-[11px] text-gray-500 mt-1">
                                        JPG or PNG format (Max 5MB)
                                    </p>
                                </div>
                                <input
                                    ref={passportPhotoInputRef}
                                    type="file"
                                    accept="image/jpeg,image/jpg,image/png"
                                    onChange={(e) => {
                                        const file = e.target.files?.[0];
                                        if (file) handleFileProcess(file, setPassportPhoto, 'passport');
                                    }}
                                    className="hidden"
                                    disabled={isSubmitting}
                                />
                            </div>
                        ) : (
                            <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/70 flex items-center justify-between gap-4">
                                <div className="flex items-center gap-3 min-w-0">
                                    {passportPhoto.preview && (
                                        <img
                                            src={passportPhoto.preview}
                                            alt="Passport"
                                            className="w-14 h-14 rounded-full object-cover border-2 border-amber-400 shadow-2xs shrink-0"
                                        />
                                    )}
                                    <div className="min-w-0">
                                        <p className="text-xs sm:text-sm font-bold text-gray-900 truncate">
                                            {passportPhoto.file.name}
                                        </p>
                                        <p className="text-[11px] text-emerald-700 font-bold">
                                            Photo Loaded
                                        </p>
                                    </div>
                                </div>

                                <Button
                                    type="button"
                                    variant="destructive"
                                    size="sm"
                                    onClick={() => handleRemoveFile(setPassportPhoto, 'passport')}
                                    disabled={isSubmitting}
                                    className="text-xs h-8 px-2.5 rounded-lg cursor-pointer"
                                >
                                    <Trash2 className="w-3.5 h-3.5 mr-1" />
                                    Change
                                </Button>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Column: Submission & Checklist Dock */}
                <div className="lg:col-span-4 sticky top-6 space-y-5">
                    <div className="bg-white rounded-2xl p-6 border border-gray-200/90 shadow-xs text-start">
                        <div className="flex items-center justify-between pb-4 border-b border-gray-100">
                            <h3 className="font-bold text-gray-900 text-base">
                                Application Checklist
                            </h3>
                            <Badge
                                variant="outline"
                                className={`text-xs font-bold ${
                                    isFormReady
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                                        : 'bg-amber-50 text-amber-900 border-amber-300'
                                }`}
                            >
                                {completedCount} of 4 ready
                            </Badge>
                        </div>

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
                                {checklist.hasIdNumber ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasIdNumber ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    ID Number Entered
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasGovId ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasGovId ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Government Document Uploaded
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasAddress ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasAddress ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Proof of Address Attached
                                </span>
                            </div>

                            <div className="flex items-center gap-2.5">
                                {checklist.hasPassport ? (
                                    <CheckCircle2 className="w-4.5 h-4.5 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4.5 h-4.5 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={checklist.hasPassport ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Passport Photograph Attached
                                </span>
                            </div>
                        </div>

                        <div className="pt-2">
                            <Button
                                onClick={handleSubmit}
                                disabled={isSubmitting || isExtractingDate || !isFormReady}
                                className={`w-full py-5 rounded-xl font-bold text-sm shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                                    isFormReady && !isSubmitting
                                        ? 'bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-extrabold ring-2 ring-amber-300/50'
                                        : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                                }`}
                            >
                                {isSubmitting ? (
                                    <span className="flex items-center gap-2">
                                        <Sparkles className="w-4 h-4 animate-spin text-gray-950" />
                                        Submitting Documents...
                                    </span>
                                ) : (
                                    <span className="flex items-center gap-2">
                                        <ShieldCheck className="w-4 h-4" />
                                        Submit Identity Credentials
                                    </span>
                                )}
                            </Button>

                            <p className="text-[11px] text-gray-400 text-center mt-2.5">
                                Secured by EazyBuka Partner Compliance Engine.
                            </p>
                        </div>
                    </div>

                    <div className="p-5 rounded-2xl bg-gray-50 border border-gray-200/80 text-start space-y-2">
                        <div className="flex items-center gap-2 text-gray-900 font-bold text-xs">
                            <Lock className="w-4 h-4 text-emerald-600" />
                            <span>Privacy & Security Guarantee</span>
                        </div>
                        <p className="text-[11px] text-gray-500 leading-relaxed">
                            Your credentials are kept encrypted and never exposed to customers. Only verified compliance administrators can view your legal documents.
                        </p>
                    </div>
                </div>
            </div>
            )}

            {/* Lightbox Modal */}
            <Dialog open={Boolean(previewModalUrl)} onOpenChange={() => setPreviewModalUrl(null)}>
                <DialogContent className="max-w-xl p-4 bg-white rounded-2xl">
                    <DialogHeader>
                        <DialogTitle className="text-sm font-bold text-gray-900">
                            Document Lightbox Preview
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
        </div>
    );
}
/** Shown instead of the form once KYC is submitted (under review) or approved. */
function KycStatusCard({
    state,
    onExpert,
    onStore,
    onDone,
}: {
    state: "pending" | "approved" | "none" | "rejected";
    onExpert: () => void;
    onStore: () => void;
    onDone: () => void;
}) {
    const approved = state === "approved";
    return (
        <div className="bg-white border border-gray-200/80 rounded-2xl p-6 sm:p-8 shadow-xs max-w-2xl mx-auto text-center space-y-5">
            <div
                className={`w-14 h-14 rounded-2xl mx-auto flex items-center justify-center ${
                    approved ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                }`}
            >
                {approved ? <CheckCircle2 className="w-7 h-7" /> : <Clock className="w-7 h-7" />}
            </div>
            <div className="space-y-1.5">
                <h2 className="text-xl font-extrabold text-gray-950">
                    {approved ? "Your identity is verified" : "Your documents are under review"}
                </h2>
                <p className="text-sm text-gray-600">
                    {approved
                        ? "Your store shows the Verified seller badge, and you can apply as a field expert."
                        : "An admin usually reviews them within 2–24 hours. We'll notify you when it's done. You can start a field-expert application in the meantime."}
                </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-2 justify-center">
                <Button onClick={onExpert} className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold rounded-xl">
                    <GraduationCap className="w-4 h-4" /> Become a field expert
                </Button>
                <Button onClick={onStore} variant="outline" className="rounded-xl font-bold">
                    <Store className="w-4 h-4" /> Manage my store
                </Button>
                <Button onClick={onDone} variant="ghost" className="rounded-xl font-bold">
                    Back
                </Button>
            </div>
        </div>
    );
}
