import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
import { REFERRALS_ENABLED } from "@/lib/features";
import {Header} from "@/components/ui/header.tsx";
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";
import React, {useState, useEffect} from "react";
import {Button} from "@/components/ui/button.tsx";
import {useAuth} from "@/context/auth-context.tsx";
import {auth, db, functions, storage} from "@/config/firebase.ts";
import {
    doc,
    collection,
    query,
    where,
    onSnapshot,
    updateDoc,
    setDoc,
    deleteDoc,
    writeBatch,
    GeoPoint,
    serverTimestamp,
    Timestamp,
} from "firebase/firestore";
import { httpsCallable } from "@/lib/callable";
import {toast} from "sonner";
import {z} from "zod";
import {fieldErrors, imageFile, nubanAccountNumber} from "@/lib/validation";
import {ref, uploadBytes, getDownloadURL, deleteObject} from "firebase/storage";
import {updateProfile, updatePassword, reauthenticateWithCredential, EmailAuthProvider} from "firebase/auth";
import { FirebaseError } from "firebase/app";
import {MiniSpinner} from "@/components/ui/mini-spinner";
import {getAccuratePosition} from "@/lib/geolocation.ts";
import {reverseGeocode} from "@/lib/utils.ts";
import {saveStoreName, storeNameError, STORE_NAME_MAX} from "@/lib/store-name";
import {Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {StatusBadge} from "@/components/ui/table.tsx";
import {Link, useNavigate} from "react-router-dom";
import {GoLocation} from "react-icons/go";
import {Upload, X, Image as ImageIcon, Check, Copy, Share2, Landmark, Trash2, CheckCircle2, Eye, EyeOff} from "lucide-react";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger
} from "@/components/ui/sheet.tsx";

import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import {RadioGroup, RadioGroupItem} from "@/components/ui/radio-group.tsx";
import { SERVICES_ENABLED } from "@/lib/features";
import { compressImage } from "@/lib/compress-image";
import { PublicProfileCard } from "@/components/settings/public-profile-card";

const nameSchema = z.object({
    firstName: z.string().trim().min(1, "Enter your first name").max(40, "First name must be at most 40 characters"),
    lastName: z.string().trim().min(1, "Enter your last name").max(40, "Last name must be at most 40 characters"),
});

const passwordSchema = z.object({
    currentPassword: z.string().min(1, "Enter your current password"),
    newPassword: z.string().min(8, "New password must be at least 8 characters"),
    confirmPassword: z.string(),
}).refine((v) => v.newPassword === v.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
}).refine((v) => v.newPassword !== v.currentPassword, {
    path: ["newPassword"],
    message: "New password must be different from the current one",
});

const bankSchema = z.object({
    bankCode: z.string().min(1, "Choose your bank"),
    accountNumber: nubanAccountNumber,
    accountName: z.string().min(1, "Wait for the account name to be verified"),
});

const DELETE_REASONS = [
    { value: "not_enough_jobs", label: "I'm not getting enough jobs" },
    { value: "switched_platform", label: "I switched to another platform" },
    { value: "privacy", label: "Privacy or security concerns" },
    { value: "other", label: "Other reasons" },
];

interface BankOption {
    name: string;
    code: string;
}

interface BankAccount {
    id: string;
    bankName: string;
    bankCode: string;
    accountNumber: string;
    accountName: string;
    isDefault?: boolean;
}

interface ProviderUserDoc {
    kycStatus?: string;
    firstName?: string;
    lastName?: string;
    businessName?: string;
    email?: string;
    phoneNumber?: string;
    photoURL?: string | null;
    address?: string;
    publicBio?: string;
    publicCity?: string;
    publicState?: string;
    coverImage?: string | null;
    location?: { latitude: number; longitude: number } | null;
}

interface VerificationDoc {
    type?: string;
    status?: string;
    service?: { name?: string };
    expertise?: { name?: string };
    videoUrl?: string;
    rejectionReason?: string | null;
    submittedAt?: unknown;
    createdAt?: unknown;
}

type VerificationStatus = "pending" | "approved" | "rejected";

interface Specialization {
    id: string;
    name: string;
    kind: "Services" | "Field Expert" | "Identity";
    proofUrl: string | null;
    status: VerificationStatus;
    rejectionReason: string | null;
    submittedAt: Date | null;
}

function toDate(value: unknown): Date | null {
    if (value instanceof Timestamp) return value.toDate();
    if (value instanceof Date) return value;
    if (typeof value === "string" || typeof value === "number") {
        const d = new Date(value);
        return isNaN(d.getTime()) ? null : d;
    }
    return null;
}

// Verification submissions come from three flows: field-expert add-details
// (type "expert"), dashboard KYC (type "identity_kyc"), and service work proof (no type).
function toSpecialization(id: string, data: VerificationDoc): Specialization {
    const rawStatus = String(data.status || "pending").toLowerCase();
    const status: VerificationStatus =
        rawStatus === "approved" || rawStatus === "verified" ? "approved"
            : rawStatus === "rejected" || rawStatus === "declined" ? "rejected"
                : "pending";

    let name = "Service";
    let kind: Specialization["kind"] = "Services";
    if (data.type === "expert") {
        kind = "Field Expert";
        name = data.expertise?.name || "Field Expertise";
    } else if (data.type === "identity_kyc") {
        kind = "Identity";
        name = "Identity Verification";
    } else {
        name = data.service?.name || "Service";
    }

    return {
        id,
        name,
        kind,
        proofUrl: data.videoUrl || null,
        status,
        rejectionReason: data.rejectionReason || null,
        submittedAt: toDate(data.submittedAt || data.createdAt),
    };
}

const TRY_AGAIN_ROUTES: Record<Specialization["kind"], string> = {
    "Services": "/service-provider/service-verification/select-services",
    "Field Expert": "/field-experts/service-verification",
    "Identity": "/dashboard/verify",
};

function SettingsPage() {
    const { user, signOut } = useAuth();
    const navigate = useNavigate();
    const [userDoc, setUserDoc] = useState<ProviderUserDoc | null>(null);
    const [loadingProfile, setLoadingProfile] = useState(true);

    useEffect(() => {
        if (!user?.uid) return;
        const unsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
            setUserDoc(snap.exists() ? (snap.data() as ProviderUserDoc) : null);
            setLoadingProfile(false);
        }, (err) => {
            console.error("Error loading provider profile:", err);
            toast.error("Could not load your profile");
            setLoadingProfile(false);
        });
        return () => unsub();
    }, [user?.uid]);

    return(
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12 overflow-x-hidden">
            <Header Title={'Settings'} />
            <Tabs defaultValue="profile" className="" >
                <TabsList className={'overflow-scroll scrollbar-hide text-xs md:text-base pl-60 lg:pl-0'}>
                    <TabsTrigger value="profile">Profile Information</TabsTrigger>
                    <TabsTrigger value="specialization">My Specialization</TabsTrigger>
                    <TabsTrigger value="banks">Banks</TabsTrigger>
                    {REFERRALS_ENABLED && <TabsTrigger value="Refer">Refer & Earn</TabsTrigger>}
                    <TabsTrigger value="Account">Account Settings</TabsTrigger>
                </TabsList>
                <TabsContent value="profile">
                    <ProfileTab userDoc={userDoc} loading={loadingProfile} />
                </TabsContent>
                <TabsContent value="specialization">
                    <SpecializationTab />
                </TabsContent>
                <TabsContent value="banks">
                    <BanksTab />
                </TabsContent>
                {REFERRALS_ENABLED && (
                    <TabsContent value="Refer">
                        <ReferTab />
                    </TabsContent>
                )}
                <TabsContent value="Account">
                    <AccountTab userDoc={userDoc} onSignedOut={async () => {
                        await signOut();
                        navigate("/");
                    }} />
                </TabsContent>
            </Tabs>
        </div>
    )
}

/* ------------------------------------------------------------------ */
/* Profile                                                             */
/* ------------------------------------------------------------------ */

function ProfileTab({ userDoc, loading }: { userDoc: ProviderUserDoc | null; loading: boolean }) {
    const { user } = useAuth();
    const [firstName, setFirstName] = useState("");
    const [lastName, setLastName] = useState("");
    // Marketplace store name (users/{uid}.businessName), shown on every listing.
    const [storeName, setStoreName] = useState("");
    const [savingProfile, setSavingProfile] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);
    const [photoPreviewURL, setPhotoPreviewURL] = useState<string | null>(null);

    const savedFirstName = userDoc?.firstName || user?.displayName?.split(" ")[0] || "";
    const savedLastName = userDoc?.lastName || user?.displayName?.split(" ").slice(1).join(" ") || "";
    const email = userDoc?.email || user?.email || "";
    const phoneNumber = userDoc?.phoneNumber || user?.phoneNumber || "";
    // The profile is read once, so remember this page's own upload or removal: without it the new
    // photo didn't show, and Remove didn't appear, until a reload.
    const [changedPhoto, setChangedPhoto] = useState<string | null | undefined>(undefined);
    const photoURL = changedPhoto !== undefined ? changedPhoto : userDoc?.photoURL || user?.photoURL || null;
    const savedStoreName = userDoc?.businessName || "";
    const nameDirty = firstName.trim() !== savedFirstName || lastName.trim() !== savedLastName;
    const storeNameDirty = storeName.trim() !== savedStoreName;
    const isDirty = nameDirty || storeNameDirty;

    // Re-seed the form whenever the saved profile changes.
    useEffect(() => {
        setFirstName(savedFirstName);
        setLastName(savedLastName);
        setStoreName(savedStoreName);
    }, [savedFirstName, savedLastName, savedStoreName]);

    const handleSaveProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.uid) return;
        const parsed = nameSchema.safeParse({ firstName, lastName });
        // A store name, once set, can be changed but not cleared.
        const storeNameProblem = storeNameDirty && (storeName.trim() || savedStoreName) ? storeNameError(storeName) : null;
        if (!parsed.success || storeNameProblem) {
            const next: Record<string, string> = parsed.success ? {} : fieldErrors(parsed.error);
            if (storeNameProblem) next.storeName = storeNameProblem;
            setErrors(next);
            toast.error(storeNameProblem || (!parsed.success && parsed.error.issues[0]?.message) || "Please check your details");
            return;
        }
        setErrors({});
        try {
            setSavingProfile(true);
            const { firstName: first, lastName: last } = parsed.data;
            if (auth.currentUser) {
                await updateProfile(auth.currentUser, { displayName: `${first} ${last}` });
            }
            if (nameDirty) {
                await setDoc(doc(db, "users", user.uid), {
                    firstName: first,
                    lastName: last,
                    updatedAt: serverTimestamp(),
                }, { merge: true });
            }
            // Also renames the seller's existing listings.
            if (storeNameDirty && storeName.trim()) await saveStoreName(user.uid, storeName);
            toast.success("Profile updated successfully!");
        } catch (err: FirebaseError | unknown) {
            console.error("Error saving profile:", err);
            toast.error(err instanceof FirebaseError ? err.message : "Failed to update profile");
        } finally {
            setSavingProfile(false);
        }
    };

    const handlePhotoSelect = (file: File) => {
        const parsedPhoto = imageFile.safeParse(file);
        if (!parsedPhoto.success) {
            toast.error(parsedPhoto.error.issues[0].message);
            return;
        }

        const reader = new FileReader();
        reader.onloadend = () => {
            setPhotoPreviewURL(reader.result as string);
            setProfilePhotoFile(file);
        };
        reader.readAsDataURL(file);
    };

    const handleUploadPhoto = async () => {
        if (!profilePhotoFile || !user?.uid || !auth.currentUser) {
            toast.error("Please select a photo first");
            return;
        }

        try {
            setUploadingPhoto(true);
            const photoRef = ref(storage, `users/${user.uid}/profile-photo`);
            await uploadBytes(photoRef, await compressImage(profilePhotoFile));
            const newPhotoURL = await getDownloadURL(photoRef);

            await updateProfile(auth.currentUser, { photoURL: newPhotoURL });
            setChangedPhoto(newPhotoURL);
            await setDoc(doc(db, "users", user.uid), {
                photoURL: newPhotoURL,
                updatedAt: serverTimestamp(),
            }, { merge: true });

            setProfilePhotoFile(null);
            setPhotoPreviewURL(null);
            toast.success("Profile photo updated successfully!");
        } catch (err: FirebaseError | unknown) {
            console.error("Error uploading photo:", err);
            const errMsg = err instanceof FirebaseError ? err.message : "Failed to upload photo";
            toast.error(errMsg || "Failed to upload photo");
        } finally {
            setUploadingPhoto(false);
        }
    };

    const handleRemovePhoto = async () => {
        if (!user?.uid || !auth.currentUser) return;

        try {
            setUploadingPhoto(true);
            const photoRef = ref(storage, `users/${user.uid}/profile-photo`);
            try {
                await deleteObject(photoRef);
            } catch {
                // File may not exist, continue
            }

            // Firebase drops a null photoURL from the request; an empty string clears it (BUG-068).
            await updateProfile(auth.currentUser, { photoURL: "" });
            setChangedPhoto(null);
            await setDoc(doc(db, "users", user.uid), {
                photoURL: null,
                updatedAt: serverTimestamp(),
            }, { merge: true });

            setProfilePhotoFile(null);
            setPhotoPreviewURL(null);
            toast.success("Profile photo removed");
        } catch (err: FirebaseError | unknown) {
            console.error("Error removing photo:", err);
            toast.error("Failed to remove photo");
        } finally {
            setUploadingPhoto(false);
        }
    };

    // Locked after KYC approval (BUG-059): the rules refuse a change, so don't offer one.
    const nameLocked = userDoc?.kycStatus === "approved";

    if (loading) {
        return <div className="flex justify-center py-12"><MiniSpinner size="sm" /></div>;
    }

    return (
        <div className="flex flex-col gap-2">
        <form onSubmit={handleSaveProfile} className={'flex flex-col gap-4 lg:w-[35%] py-4'}>
            {/* Profile Photo Section */}
            <div className={'space-y-3'}>
                <div className={'flex items-center gap-3'}>
                    <div className={'overflow-hidden rounded-xl w-20 h-20 shrink-0 bg-gray-100 border-2 border-amber-200 flex items-center justify-center'}>
                        {photoURL ? (
                            <img src={photoURL} alt="Profile" className="w-full h-full object-cover"/>
                        ) : (
                            <ImageIcon className="w-8 h-8 text-gray-400" />
                        )}
                    </div>
                    <div className={'flex flex-col gap-2 flex-1 min-w-0'}>
                        <p className={'text-xs font-semibold text-gray-700'}>Profile Photo</p>
                        <p className={'text-[11px] text-gray-500'}>Users see this when deciding to hire you - builds trust & increases bookings</p>
                        <div className="flex flex-wrap gap-2">
                            <Button
                                type="button"
                                size="sm"
                                onClick={() => document.getElementById("photo-input-provider")?.click()}
                                disabled={uploadingPhoto}
                                className="h-8 gap-1 text-xs bg-primary text-black hover:bg-primary/90"
                            >
                                <Upload className="w-3 h-3" />
                                Change
                            </Button>
                            {photoURL && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="destructive"
                                    onClick={handleRemovePhoto}
                                    disabled={uploadingPhoto}
                                    className="h-8 gap-1 text-xs bg-red-600 hover:bg-red-700"
                                >
                                    <X className="w-3 h-3" />
                                    Remove
                                </Button>
                            )}
                        </div>
                    </div>
                </div>
                <input
                    id="photo-input-provider"
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => e.target.files?.[0] && handlePhotoSelect(e.target.files[0])}
                    disabled={uploadingPhoto}
                />

                {/* Photo Preview */}
                {photoPreviewURL && (
                    <div className={'p-3 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2'}>
                        <div className={'flex items-start gap-2'}>
                            <div className={'w-16 h-16 rounded-lg overflow-hidden border-2 border-amber-300 bg-white shrink-0'}>
                                <img src={photoPreviewURL} alt="Preview" className="w-full h-full object-cover"/>
                            </div>
                            <div className={'flex-1 text-xs space-y-2'}>
                                <p className={'font-semibold text-gray-900'}>New Profile Photo</p>
                                <div className={'flex gap-2'}>
                                    <Button
                                        type="button"
                                        size="sm"
                                        onClick={handleUploadPhoto}
                                        disabled={uploadingPhoto}
                                        className="h-7 text-[11px] bg-primary text-black hover:bg-primary/90"
                                    >
                                        {uploadingPhoto ? (
                                            <>
                                                <MiniSpinner size="xs" className="mr-1" />
                                                Uploading...
                                            </>
                                        ) : (
                                            <>
                                                <Check className="w-3 h-3 mr-1" />
                                                Save
                                            </>
                                        )}
                                    </Button>
                                    <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                            setPhotoPreviewURL(null);
                                            setProfilePhotoFile(null);
                                        }}
                                        disabled={uploadingPhoto}
                                        className="h-7 text-[11px]"
                                    >
                                        Cancel
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            <div>
                <Label htmlFor="firstName" className={'py-3 mt-3'}>First Name</Label>
                <Input id="firstName" value={firstName} onChange={(e) => setFirstName(e.target.value)} placeholder={'Input First Name..'}
                    disabled={nameLocked} className={nameLocked ? "bg-gray-50 text-gray-500" : undefined} />
                {errors.firstName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.firstName}</p>}
            </div>

            <div>
                <Label htmlFor="lastName" className={'py-3 mt-3'}>Last Name</Label>
                <Input id="lastName" value={lastName} onChange={(e) => setLastName(e.target.value)} placeholder={'Input Last Name..'}
                    disabled={nameLocked} className={nameLocked ? "bg-gray-50 text-gray-500" : undefined} />
                {errors.lastName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.lastName}</p>}
                {nameLocked && (
                    <p className="text-[11px] text-gray-500 mt-1">
                        Your name is locked now that your identity is verified: withdrawals go only to a bank account in this name. To correct it, contact EazyBuka support.
                    </p>
                )}
            </div>

            <div>
                <Label htmlFor="storeName" className={'py-3 mt-3'}>Store Name</Label>
                <Input id="storeName" value={storeName} maxLength={STORE_NAME_MAX} onChange={(e) => setStoreName(e.target.value)} placeholder={"e.g. Ada's Beauty Supplies"} />
                <p className="text-[11px] text-gray-400 mt-1">Buyers see this on your marketplace listings.</p>
                {errors.storeName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.storeName}</p>}
            </div>

            <div>
                <Label htmlFor="email" className={'py-3 mt-3'}>Email</Label>
                <Input id="email" value={email} disabled placeholder={'No email linked'} className="bg-gray-50 text-gray-500" />
            </div>

            <div>
                <Label htmlFor="phone" className={'py-3 mt-3'}>Phone Number</Label>
                <Input id="phone" value={phoneNumber} disabled placeholder={'No phone number linked'} className="bg-gray-50 text-gray-500" />
                <p className="text-[11px] text-gray-400 mt-1">Email and phone are linked to your sign-in and can't be changed here.</p>
            </div>

            <Button
                type="submit"
                disabled={savingProfile || !isDirty}
                className="bg-[#FFDB58] hover:bg-[#ebd550] text-gray-900 font-medium mt-2"
            >
                {savingProfile ? (
                    <>
                        <MiniSpinner size="sm" className="mr-2" />
                        Saving...
                    </>
                ) : (
                    "Save Changes"
                )}
            </Button>
        </form>
        {user?.uid && <PublicProfileCard uid={user.uid} saved={userDoc} />}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Specializations (verification submissions)                          */
/* ------------------------------------------------------------------ */

function SpecializationTab() {
    const { user } = useAuth();
    const navigate = useNavigate();
    const [statusFilter, setStatusFilter] = useState<string>("all");
    const [specializations, setSpecializations] = useState<Specialization[]>([]);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!user?.uid) return;
        const q = query(collection(db, "verification"), where("userId", "==", user.uid));
        const unsub = onSnapshot(q, (snap) => {
            const list = snap.docs
                .map((d) => toSpecialization(d.id, d.data() as VerificationDoc))
                .sort((a, b) => (b.submittedAt?.getTime() ?? 0) - (a.submittedAt?.getTime() ?? 0));
            setSpecializations(list);
            setLoading(false);
        }, (err) => {
            console.error("Error loading specializations:", err);
            toast.error("Could not load your specializations");
            setLoading(false);
        });
        return () => unsub();
    }, [user?.uid]);

    const filteredSpecializations = statusFilter === "all"
        ? specializations
        : specializations.filter(spec => spec.status === statusFilter);

    return (
        <div className={'w-full'}>
            <div className={'flex items-center justify-between w-full mb-4 mt-4'}>
                <p>{statusFilter.toUpperCase()}</p>

                <Select value={statusFilter} onValueChange={setStatusFilter}>
                    <SelectTrigger className="w-[200px]">
                        <SelectValue placeholder="---Select Status---" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup>
                            <SelectItem value="all">All</SelectItem>
                            <SelectItem value="pending">Pending</SelectItem>
                            <SelectItem value="approved">Approved</SelectItem>
                            <SelectItem value="rejected">Rejected</SelectItem>
                        </SelectGroup>
                    </SelectContent>
                </Select>
            </div>

            {loading ? (
                <div className="flex justify-center py-12"><MiniSpinner size="sm" /></div>
            ) : filteredSpecializations.length === 0 ? (
                <Card className="border border-dashed py-10 text-center">
                    <CardContent className="flex flex-col items-center gap-3">
                        <p className="font-semibold text-sm text-gray-900">
                            {specializations.length === 0 ? "No specializations yet" : `No ${statusFilter} specializations`}
                        </p>
                        {specializations.length === 0 && (
                            <>
                                <p className="text-xs text-gray-500 max-w-sm">
                                    Get verified for a service or as a field expert to start receiving requests.
                                </p>
                                <div className="flex gap-2">
                                    {SERVICES_ENABLED && (
                                        <Button size="sm" variant="outline" onClick={() => navigate(TRY_AGAIN_ROUTES["Services"])}>Add a Service</Button>
                                    )}
                                    <Button size="sm" variant="outline" onClick={() => navigate(TRY_AGAIN_ROUTES["Field Expert"])}>Become a Field Expert</Button>
                                </div>
                            </>
                        )}
                    </CardContent>
                </Card>
            ) : (
                <div className={'grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1'}>
                    {filteredSpecializations.map((spec) => (
                        <Card key={spec.id} className={'p-4'}>
                            <CardContent className={'flex items-start justify-between gap-3 p-0'}>
                                <div className={'flex flex-col text-sm items-start gap-3 min-w-0'}>
                                    <div className={'flex flex-col gap-1 items-start'}>
                                        <p className="font-semibold">{spec.name}</p>
                                        <p className={'text-xs text-gray-500'}>{spec.kind}</p>
                                    </div>
                                    {spec.proofUrl && (
                                        <div className={'flex flex-col items-start min-w-0 max-w-full'}>
                                            <p className="text-xs text-gray-500">Uploaded URL</p>
                                            <a
                                                href={spec.proofUrl}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className={'text-xs text-blue-600 underline truncate max-w-full'}
                                            >
                                                {spec.proofUrl}
                                            </a>
                                        </div>
                                    )}
                                    {spec.status === "rejected" && spec.rejectionReason && (
                                        <p className="text-xs text-red-600 text-start">{spec.rejectionReason}</p>
                                    )}
                                </div>

                                <div className={'flex items-end flex-col gap-2 shrink-0'}>
                                    <StatusBadge status={spec.status} />
                                    {spec.submittedAt && (
                                        <p className={'text-xs text-gray-500'}>
                                            {spec.submittedAt.toLocaleString("en-NG", { dateStyle: "medium", timeStyle: "short" })}
                                        </p>
                                    )}
                                    {spec.status === "rejected" && (
                                        <Button
                                            size="sm"
                                            className="mt-2"
                                            onClick={() => navigate(TRY_AGAIN_ROUTES[spec.kind])}
                                        >
                                            Try Again
                                        </Button>
                                    )}
                                </div>
                            </CardContent>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Banks                                                               */
/* ------------------------------------------------------------------ */

function BanksTab() {
    const { user } = useAuth();
    const [savedBanks, setSavedBanks] = useState<BankAccount[]>([]);
    const [loadingSaved, setLoadingSaved] = useState(true);
    const [isAddBankOpen, setIsAddBankOpen] = useState(false);

    const [bankList, setBankList] = useState<BankOption[]>([]);
    const [loadingBankList, setLoadingBankList] = useState(false);
    const [bankListError, setBankListError] = useState(false);

    const [selectedBankCode, setSelectedBankCode] = useState("");
    const [accountNumber, setAccountNumber] = useState("");
    const [resolvedAccountName, setResolvedAccountName] = useState("");
    const [isResolving, setIsResolving] = useState(false);
    const [setAsDefault, setSetAsDefault] = useState(false);
    const [isSavingBank, setIsSavingBank] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});

    useEffect(() => {
        if (!user?.uid) return;
        const unsub = onSnapshot(collection(db, "wallets", user.uid, "bankAccounts"), (snap) => {
            setSavedBanks(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<BankAccount, "id">) })));
            setLoadingSaved(false);
        }, (err) => {
            console.error("Error loading bank accounts:", err);
            toast.error("Could not load your bank accounts");
            setLoadingSaved(false);
        });
        return () => unsub();
    }, [user?.uid]);

    const fetchBankList = async () => {
        setLoadingBankList(true);
        setBankListError(false);
        try {
            const getBanksFn = httpsCallable<void, { success: boolean; banks: BankOption[] }>(functions, "getNigerianBanks");
            const res = await getBanksFn();
            setBankList(res.data?.banks || []);
        } catch (err) {
            console.error("Error loading bank list:", err);
            setBankListError(true);
        } finally {
            setLoadingBankList(false);
        }
    };

    // Resolve the account name with Paystack once a bank and 10 digits are entered.
    useEffect(() => {
        setResolvedAccountName("");
        if (!selectedBankCode || !nubanAccountNumber.safeParse(accountNumber).success) return;
        let cancelled = false;
        (async () => {
            setIsResolving(true);
            try {
                const resolveFn = httpsCallable<
                    { accountNumber: string; bankCode: string },
                    { success: boolean; accountName: string }
                >(functions, "resolveBankAccount");
                const res = await resolveFn({ accountNumber, bankCode: selectedBankCode });
                if (!cancelled && res.data?.accountName) setResolvedAccountName(res.data.accountName);
            } catch (err: FirebaseError | unknown) {
                console.error("Error resolving bank account:", err);
                if (!cancelled) toast.error(err instanceof FirebaseError ? err.message : "Could not verify this account number");
            } finally {
                if (!cancelled) setIsResolving(false);
            }
        })();
        return () => { cancelled = true; };
    }, [accountNumber, selectedBankCode]);

    const resetForm = () => {
        setSelectedBankCode("");
        setAccountNumber("");
        setResolvedAccountName("");
        setSetAsDefault(false);
        setErrors({});
    };

    const handleAddBank = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.uid) return;
        const parsed = bankSchema.safeParse({ bankCode: selectedBankCode, accountNumber, accountName: resolvedAccountName });
        if (!parsed.success) {
            setErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check the bank details");
            return;
        }
        setErrors({});
        if (savedBanks.some((b) => b.accountNumber === accountNumber && b.bankCode === selectedBankCode)) {
            toast.error("This bank account is already saved");
            return;
        }

        try {
            setIsSavingBank(true);
            const makeDefault = savedBanks.length === 0 || setAsDefault;
            const batch = writeBatch(db);
            if (makeDefault) {
                savedBanks.filter((b) => b.isDefault).forEach((b) => {
                    batch.update(doc(db, "wallets", user.uid, "bankAccounts", b.id), { isDefault: false });
                });
            }
            batch.set(doc(collection(db, "wallets", user.uid, "bankAccounts")), {
                bankName: bankList.find((b) => b.code === selectedBankCode)?.name || "",
                bankCode: selectedBankCode,
                accountNumber,
                accountName: resolvedAccountName,
                isDefault: makeDefault,
                createdAt: serverTimestamp(),
            });
            await batch.commit();
            toast.success("Bank account added");
            resetForm();
            setIsAddBankOpen(false);
        } catch (err: FirebaseError | unknown) {
            console.error("Error adding bank account:", err);
            toast.error(err instanceof FirebaseError ? err.message : "Failed to save bank account");
        } finally {
            setIsSavingBank(false);
        }
    };

    const handleSetDefault = async (bankId: string) => {
        if (!user?.uid) return;
        try {
            const batch = writeBatch(db);
            savedBanks.forEach((b) => {
                batch.update(doc(db, "wallets", user.uid, "bankAccounts", b.id), { isDefault: b.id === bankId });
            });
            await batch.commit();
            toast.success("Default bank account updated");
        } catch (err) {
            console.error("Error setting default bank:", err);
            toast.error("Failed to update default bank");
        }
    };

    const handleDeleteBank = async (bank: BankAccount) => {
        if (!user?.uid) return;
        try {
            await deleteDoc(doc(db, "wallets", user.uid, "bankAccounts", bank.id));
            // Keep a default account when the default one is removed.
            const next = savedBanks.find((b) => b.id !== bank.id);
            if (bank.isDefault && next) {
                await updateDoc(doc(db, "wallets", user.uid, "bankAccounts", next.id), { isDefault: true });
            }
            toast.success("Bank account removed");
        } catch (err) {
            console.error("Error removing bank account:", err);
            toast.error("Failed to remove bank account");
        }
    };

    return (
        <div>
            <div className={'flex items-center justify-between gap-4 py-4'}>
                <p className="text-sm text-gray-500 text-start">Saved accounts appear as quick options when you withdraw.</p>
                <Sheet open={isAddBankOpen} onOpenChange={(open) => {
                    setIsAddBankOpen(open);
                    // Load the bank list the first time the sheet opens.
                    if (open && bankList.length === 0 && !loadingBankList) fetchBankList();
                    if (!open) resetForm();
                }}>
                    <SheetTrigger asChild>
                        <Button className="shrink-0">Add New</Button>
                    </SheetTrigger>
                    <SheetContent className={'overflow-scroll scrollbar-hide'}>
                        <SheetHeader>
                            <SheetTitle className="text-xl font-semibold">Add Bank</SheetTitle>
                            <SheetDescription>We verify the account name with your bank automatically.</SheetDescription>
                        </SheetHeader>

                        <form onSubmit={handleAddBank} className="flex flex-col h-full">
                            <div className="py-2 px-4 w-full flex flex-col gap-8">
                                <div className={'w-full'}>
                                    <Label className={'mb-4 text-xs'}>Bank Name</Label>
                                    {bankListError ? (
                                        <div className="text-xs text-red-600 flex items-center gap-2">
                                            Couldn't load banks.
                                            <Button type="button" size="sm" variant="outline" onClick={fetchBankList}>Retry</Button>
                                        </div>
                                    ) : (
                                        <Select value={selectedBankCode} onValueChange={setSelectedBankCode} disabled={loadingBankList}>
                                            <SelectTrigger className="w-full">
                                                <SelectValue placeholder={loadingBankList ? "Loading banks..." : "---Select Bank---"} />
                                            </SelectTrigger>
                                            <SelectContent className="max-h-72">
                                                <SelectGroup>
                                                    {bankList.map((bank) => (
                                                        <SelectItem key={bank.code} value={bank.code}>{bank.name}</SelectItem>
                                                    ))}
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    )}
                                    {errors.bankCode && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.bankCode}</p>}
                                </div>

                                <div className={'w-full'}>
                                    <Label className={'mb-4 text-xs'}>Account Number</Label>
                                    <Input
                                        inputMode="numeric"
                                        maxLength={10}
                                        value={accountNumber}
                                        onChange={(e) => setAccountNumber(e.target.value.replace(/\D/g, "").slice(0, 10))}
                                        placeholder="Enter 10-digit Account Number"
                                        className="font-mono tracking-widest"
                                    />
                                    {errors.accountNumber && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.accountNumber}</p>}
                                </div>

                                <div className={'w-full'}>
                                    <Label className={'mb-4 text-xs'}>Account Name</Label>
                                    <div className="h-9 px-3 rounded-md border bg-gray-50 flex items-center gap-2 text-sm">
                                        {isResolving ? (
                                            <><MiniSpinner size="xs" /> <span className="text-gray-500">Verifying...</span></>
                                        ) : resolvedAccountName ? (
                                            <><CheckCircle2 className="h-4 w-4 text-green-600" /> <span className="font-semibold uppercase">{resolvedAccountName}</span></>
                                        ) : (
                                            <span className="text-gray-400">Filled in after verification</span>
                                        )}
                                    </div>
                                    {errors.accountName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.accountName}</p>}
                                </div>

                                {savedBanks.length > 0 && (
                                    <label className="flex items-center gap-2 text-sm cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={setAsDefault}
                                            onChange={(e) => setSetAsDefault(e.target.checked)}
                                            className="h-4 w-4"
                                        />
                                        Set as default payout account
                                    </label>
                                )}
                            </div>

                            <SheetFooter className="flex flex-col space-y-2">
                                <Button
                                    type="submit"
                                    disabled={isSavingBank || isResolving || !resolvedAccountName}
                                    className="w-full bg-blue-600 hover:bg-blue-700"
                                >
                                    {isSavingBank ? <><MiniSpinner size="sm" className="mr-2" /> Saving...</> : "Add Bank"}
                                </Button>
                                <SheetClose asChild>
                                    <Button type="button" variant="outline" className="w-full">Close</Button>
                                </SheetClose>
                            </SheetFooter>
                        </form>
                    </SheetContent>
                </Sheet>
            </div>

            {loadingSaved ? (
                <div className="flex justify-center py-12"><MiniSpinner size="sm" /></div>
            ) : savedBanks.length === 0 ? (
                <Card className="border border-dashed py-10 text-center">
                    <CardContent className="flex flex-col items-center gap-3">
                        <Landmark className="h-8 w-8 text-gray-400" />
                        <p className="font-semibold text-sm text-gray-900">No bank accounts added yet</p>
                        <p className="text-xs text-gray-500 max-w-sm">Add a bank account to withdraw your earnings faster.</p>
                    </CardContent>
                </Card>
            ) : (
                <div className={'flex flex-col gap-3 w-full py-4'}>
                    {savedBanks.map((bank) => (
                        <div
                            key={bank.id}
                            className={`flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-sm bg-[#FFFEF9] p-4 shadow-sm rounded-lg border ${bank.isDefault ? "border-amber-300" : "border-transparent"}`}
                        >
                            <p className="font-semibold uppercase text-start">{bank.accountName}</p>
                            <p className="text-start">{bank.bankName}</p>
                            <p className="font-mono">{bank.accountNumber}</p>
                            <div className="flex items-center gap-2">
                                {bank.isDefault ? (
                                    <span className="text-xs text-green-700 flex items-center gap-1 font-medium">
                                        <Check className="h-3 w-3" /> Default
                                    </span>
                                ) : (
                                    <Button size="sm" variant="ghost" className="h-8 text-xs" onClick={() => handleSetDefault(bank.id)}>
                                        Make Default
                                    </Button>
                                )}
                                <AlertDialog>
                                    <AlertDialogTrigger asChild>
                                        <Button size="sm" variant="ghost" className="h-8 text-xs text-red-600 hover:text-red-700 hover:bg-red-50 gap-1">
                                            <Trash2 className="h-3.5 w-3.5" /> Remove
                                        </Button>
                                    </AlertDialogTrigger>
                                    <AlertDialogContent>
                                        <AlertDialogHeader>
                                            <AlertDialogTitle>Remove this bank account?</AlertDialogTitle>
                                            <AlertDialogDescription>
                                                {bank.bankName} •••• {bank.accountNumber.slice(-4)} will no longer appear when you withdraw.
                                            </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                                            <AlertDialogAction onClick={() => handleDeleteBank(bank)}>Remove</AlertDialogAction>
                                        </AlertDialogFooter>
                                    </AlertDialogContent>
                                </AlertDialog>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Refer & Earn                                                        */
/* ------------------------------------------------------------------ */

function ReferTab() {
    const { user } = useAuth();
    const [copied, setCopied] = useState(false);

    // Same derivation as the user app, so a code means the same person in both apps.
    const referralCode = user?.uid ? `EB-${user.uid.substring(0, 6).toUpperCase()}` : "";
    const shareUrl = `${window.location.origin}/sign-up?ref=${referralCode}`;

    const handleCopy = async () => {
        try {
            await navigator.clipboard.writeText(referralCode);
            setCopied(true);
            toast.success("Referral code copied");
            setTimeout(() => setCopied(false), 2500);
        } catch {
            toast.error("Failed to copy code");
        }
    };

    const handleShare = async () => {
        const text = `Join me on EazyBuka as a provider. Use my referral code ${referralCode} when you sign up.`;
        if (navigator.share) {
            try {
                await navigator.share({ title: "Join me on EazyBuka", text, url: shareUrl });
                return;
            } catch {
                // Cancelled or unsupported, fall back to copying the link
            }
        }
        try {
            await navigator.clipboard.writeText(shareUrl);
            toast.success("Referral link copied");
        } catch {
            toast.error("Failed to copy link");
        }
    };

    if (!referralCode) return null;

    return (
        <div className={'flex flex-col gap-6 py-4 lg:w-[45%] items-start'}>
            <div className="text-start space-y-2">
                <p className="text-lg font-semibold">Invite other providers</p>
                <p className="text-sm text-gray-500">
                    Share your code with artisans and experts you trust. They can enter it when they sign up, or open your link and it's filled in for them.
                </p>
            </div>

            <div className="w-full">
                <p className={'text-sm text-start text-gray-700'}>Your Referral code</p>
                <div className={'flex items-center gap-3 mt-2'}>
                    <div className={'flex-1 border-2 border-dashed rounded-lg flex items-center justify-center py-2 font-mono text-lg font-bold tracking-widest'}>
                        {referralCode}
                    </div>
                    <Button type="button" variant="outline" onClick={handleCopy} className="gap-1" aria-label="Copy referral code">
                        {copied ? <Check className="h-4 w-4 text-green-600" /> : <Copy className="h-4 w-4" />}
                        {copied ? "Copied" : "Copy"}
                    </Button>
                </div>
            </div>

            <Button onClick={handleShare} className={'flex items-center bg-[#FFDB58] hover:bg-[#ebd550] text-gray-900 gap-2 w-full'}>
                <Share2 className="h-4 w-4" />
                Share Referral Link
            </Button>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* Account settings                                                    */
/* ------------------------------------------------------------------ */

function AccountTab({ userDoc, onSignedOut }: { userDoc: ProviderUserDoc | null; onSignedOut: () => Promise<void> }) {
    const { user } = useAuth();
    const [updatingLocation, setUpdatingLocation] = useState(false);

    const [currentPassword, setCurrentPassword] = useState("");
    const [newPassword, setNewPassword] = useState("");
    const [confirmPassword, setConfirmPassword] = useState("");
    const [showPasswords, setShowPasswords] = useState(false);
    const [changingPassword, setChangingPassword] = useState(false);
    const [passwordErrors, setPasswordErrors] = useState<Record<string, string>>({});

    const [deleteReason, setDeleteReason] = useState("");
    const [requestingDeletion, setRequestingDeletion] = useState(false);

    const hasPassword = !!user?.providerData.some((p) => p.providerId === "password");
    const coords = userDoc?.location?.latitude != null && userDoc?.location?.longitude != null
        ? { lat: userDoc.location.latitude, lng: userDoc.location.longitude }
        : null;
    const currentAddress = userDoc?.address || (coords ? `${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}` : "");

    const handleUpdateLocation = async () => {
        if (!user?.uid) {
            toast.error("You must be logged in to update your location");
            return;
        }

        setUpdatingLocation(true);
        toast.info("Acquiring GPS location...");

        try {
            let lat: number;
            let lng: number;
            let accuracy: number = 0;

            try {
                const best = await getAccuratePosition({ desiredAccuracyM: 50, timeoutMs: 12000 });
                lat = best.latitude;
                lng = best.longitude;
                accuracy = best.accuracy;
            } catch {
                const pos = await new Promise<GeolocationPosition>((resolve, reject) => {
                    navigator.geolocation.getCurrentPosition(resolve, reject, {
                        enableHighAccuracy: true,
                        timeout: 10000,
                        maximumAge: 0,
                    });
                });
                lat = pos.coords.latitude;
                lng = pos.coords.longitude;
                accuracy = pos.coords.accuracy;
            }

            let formattedAddress = "";
            try {
                const geoResult = await reverseGeocode(lat, lng);
                formattedAddress = geoResult.formattedAddress;
            } catch {
                formattedAddress = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
            }

            await updateDoc(doc(db, "users", user.uid), {
                location: new GeoPoint(lat, lng),
                locationAccuracy: accuracy,
                address: formattedAddress,
                locationEnabled: true,
                locationUpdatedAt: new Date().toISOString(),
                updatedAt: serverTimestamp(),
            });

            toast.success("Location updated successfully!");
        } catch (error: GeolocationPositionError | FirebaseError | unknown) {
            console.error("Error updating location:", error);
            const errMsg = error instanceof FirebaseError ? error.message : error instanceof GeolocationPositionError ? error.message : "Failed to acquire location. Please ensure location permissions are enabled.";
            toast.error(errMsg || "Failed to acquire location. Please ensure location permissions are enabled.");
        } finally {
            setUpdatingLocation(false);
        }
    };

    const handleChangePassword = async (e: React.FormEvent) => {
        e.preventDefault();
        const currentUser = auth.currentUser;
        if (!currentUser?.email) {
            toast.error("No email is linked to this account");
            return;
        }
        const parsed = passwordSchema.safeParse({ currentPassword, newPassword, confirmPassword });
        if (!parsed.success) {
            setPasswordErrors(fieldErrors(parsed.error));
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return;
        }
        setPasswordErrors({});
        try {
            setChangingPassword(true);
            await reauthenticateWithCredential(currentUser, EmailAuthProvider.credential(currentUser.email, currentPassword));
            await updatePassword(currentUser, newPassword);
            setCurrentPassword("");
            setNewPassword("");
            setConfirmPassword("");
            toast.success("Password changed");
        } catch (err: FirebaseError | unknown) {
            console.error("Error changing password:", err);
            const code = err instanceof FirebaseError ? err.code : "";
            if (code === "auth/wrong-password" || code === "auth/invalid-credential") {
                setPasswordErrors({ currentPassword: "Current password is incorrect" });
                toast.error("Current password is incorrect");
            } else if (code === "auth/too-many-requests") {
                toast.error("Too many attempts. Please wait a few minutes and try again.");
            } else if (code === "auth/weak-password") {
                setPasswordErrors({ newPassword: "Choose a stronger password" });
                toast.error("Choose a stronger password");
            } else {
                toast.error(err instanceof FirebaseError ? err.message : "Failed to change password");
            }
        } finally {
            setChangingPassword(false);
        }
    };

    // Wallet balances and payouts must be settled before an account is closed,
    // so this records the request for the team to action rather than deleting data here.
    const handleRequestDeletion = async () => {
        if (!user?.uid) return;
        try {
            setRequestingDeletion(true);
            // A server-side request (BUG-069, NDPA): recorded, acknowledged by email, shown to
            // admins, settled and completed within 30 days (functions/src/account-deletion.ts).
            const res = await httpsCallable<{ reason: string | null }, { status: string; respondBy: number }>(functions, "requestAccountDeletion")({
                reason: deleteReason || null,
            });
            const by = new Date(res.data.respondBy).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
            toast.success(`Deletion requested. We'll settle your wallet and delete your account by ${by}.`);
            await onSignedOut();
        } catch (err) {
            console.error("Error requesting account deletion:", err);
            toast.error("Failed to request account deletion");
        } finally {
            setRequestingDeletion(false);
        }
    };

    const passwordType = showPasswords ? "text" : "password";

    return (
        <div className={'flex flex-col gap-3 lg:w-[45%] py-4 items-start pb-20'}>
            <div className={'flex flex-col gap-2 items-start w-full'}>
                <p className="font-bold text-gray-900 text-sm">Location Details</p>
                <p className={'text-xs text-gray-500 text-start'}>
                    We use your GPS location to match you with nearby service requests and orders. Keep your location updated to receive booking requests near you.
                </p>
                {currentAddress ? (
                    <div className="mt-2 p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-gray-700 w-full text-start">
                        <span className="font-semibold text-gray-900 block mb-0.5">Current Saved Location:</span>
                        <p className="text-gray-600 line-clamp-2">{currentAddress}</p>
                        {coords && (
                            <p className="text-[10px] text-gray-400 mt-1">
                                Coords: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
                            </p>
                        )}
                    </div>
                ) : (
                    <p className="text-xs text-red-600">No location saved yet. You won't receive nearby requests until you add one.</p>
                )}
            </div>

            <Button
                onClick={handleUpdateLocation}
                disabled={updatingLocation}
                className={'flex items-center justify-center w-full bg-[#FFDB58] hover:bg-[#ebd550] text-gray-900 font-medium gap-3 mt-4 cursor-pointer shadow-xs'}
            >
                {updatingLocation ? (
                    <>
                        <MiniSpinner size="sm" />
                        <p>Acquiring GPS...</p>
                    </>
                ) : (
                    <>
                        <p>Update Current Location</p>
                        <GoLocation className="text-base" />
                    </>
                )}
            </Button>

            <p className={'mt-4 font-bold text-gray-900 text-sm'}>Change Password</p>

            {hasPassword ? (
                <form onSubmit={handleChangePassword} className="w-full flex flex-col gap-3">
                    <div className={'w-full'}>
                        <Label className={'mb-4 text-xs'}>Current Password</Label>
                        <Input placeholder="******" type={passwordType} autoComplete="current-password"
                               value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
                        {passwordErrors.currentPassword && <p className="text-[11px] font-semibold text-red-600 mt-1 text-start">{passwordErrors.currentPassword}</p>}
                    </div>

                    <div className={'w-full'}>
                        <Label className={'mb-4 text-xs'}>New Password</Label>
                        <Input placeholder="******" type={passwordType} autoComplete="new-password"
                               value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
                        {passwordErrors.newPassword && <p className="text-[11px] font-semibold text-red-600 mt-1 text-start">{passwordErrors.newPassword}</p>}
                    </div>

                    <div className={'w-full'}>
                        <Label className={'mb-4 text-xs'}>Confirm Password</Label>
                        <Input placeholder="******" type={passwordType} autoComplete="new-password"
                               value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
                        {passwordErrors.confirmPassword && <p className="text-[11px] font-semibold text-red-600 mt-1 text-start">{passwordErrors.confirmPassword}</p>}
                    </div>

                    <div className="flex items-center justify-between w-full text-xs">
                        <button type="button" onClick={() => setShowPasswords((s) => !s)} className="flex items-center gap-1 text-gray-600 hover:text-gray-900">
                            {showPasswords ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                            {showPasswords ? "Hide passwords" : "Show passwords"}
                        </button>
                        <Link to="/forgot-password" className="text-gray-600 underline hover:text-gray-900">Forgot current password?</Link>
                    </div>

                    <Button
                        type="submit"
                        variant="outline"
                        disabled={changingPassword || !currentPassword || !newPassword || !confirmPassword}
                        className="w-full"
                    >
                        {changingPassword ? <><MiniSpinner size="sm" className="mr-2" /> Updating...</> : "Update Password"}
                    </Button>
                </form>
            ) : (
                <p className="text-xs text-gray-500 text-start">
                    You sign in with Google, so there's no EazyBuka password to change. Manage your password from your Google account.
                </p>
            )}

            <AlertDialog>
                <AlertDialogTrigger asChild>
                    <Button className={'w-full bg-red-400 hover:bg-red-500 mt-8'}>
                        <p>Delete Account</p>
                    </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                        <AlertDialogDescription>
                            We'll settle any wallet balance and then permanently close your provider account. You'll be signed out now.
                        </AlertDialogDescription>

                        <div>
                            <Label className={'mb-4 text-xs'}>What's your reason? (optional)</Label>
                            <RadioGroup value={deleteReason} onValueChange={setDeleteReason} className={'flex flex-col gap-3'}>
                                {DELETE_REASONS.map((reason) => (
                                    <div key={reason.value} className="flex items-center space-x-2">
                                        <RadioGroupItem value={reason.value} id={`delete-${reason.value}`} />
                                        <Label htmlFor={`delete-${reason.value}`} className="font-normal cursor-pointer">{reason.label}</Label>
                                    </div>
                                ))}
                            </RadioGroup>
                        </div>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={requestingDeletion}>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={handleRequestDeletion} disabled={requestingDeletion} className="bg-red-600 hover:bg-red-700">
                            {requestingDeletion ? "Requesting..." : "Proceed"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export default SettingsPage;
