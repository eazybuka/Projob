import { useState, useEffect } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { Header } from "@/components/ui/header";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { REFERRALS_ENABLED } from "@/lib/features";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "@/components/ui/sheet";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "@/components/ui/dialog";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
    User as UserIcon,
    Landmark,
    Gift,
    Shield,
    Copy,
    Check,
    Share2,
    MapPin,
    Trash2,
    Plus,
    AlertTriangle,
    Mail,
    Phone,
    Home,
    KeyRound,
    Sparkles,
    CheckCircle2,
    Upload,
    X,
    Image as ImageIcon
} from "lucide-react";
import { MiniSpinner } from "@/components/ui/mini-spinner";
import { useAuth } from "@/context/auth-context";
import { auth, db, functions, storage } from "@/config/firebase";
import { updateProfile } from "firebase/auth";
import { ref, uploadBytes, getDownloadURL, deleteObject } from "firebase/storage";
import {
    doc,
    collection,
    onSnapshot,
    setDoc,
    deleteDoc,
    updateDoc,
    serverTimestamp
} from "firebase/firestore";
import { httpsCallable } from "@/lib/callable";
import { toast } from "sonner";
import { z } from "zod";
import { fieldErrors, imageFile, nubanAccountNumber, optionalNigerianPhone } from "@/lib/validation";
import { matchCity, matchRegion, useGeoRegions } from "@/lib/shipping";
import { compressImage } from "@/lib/compress-image";

const OTHER_CITY = "__other";

const profileSchema = z.object({
    firstName: z.string().trim().min(1, "Enter your first name").max(40, "First name must be at most 40 characters"),
    lastName: z.string().trim().min(1, "Enter your last name").max(40, "Last name must be at most 40 characters"),
    phoneNumber: optionalNigerianPhone,
    address: z.string().trim().max(200, "Address must be at most 200 characters"),
    city: z.string().trim().max(60, "City must be at most 60 characters"),
    stateCode: z.string(),
    knownStateCodes: z.array(z.string()),
}).superRefine((v, ctx) => {
    if (v.stateCode && !v.knownStateCodes.includes(v.stateCode)) {
        ctx.addIssue({ code: "custom", path: ["stateCode"], message: "Choose a state from the list" });
    }
});

const bankSchema = z.object({
    bankCode: z.string().min(1, "Choose your bank"),
    accountNumber: nubanAccountNumber,
});

interface BankAccount {
    id: string;
    bankName: string;
    bankCode: string;
    accountNumber: string;
    accountName: string;
    isDefault?: boolean;
    createdAt?: any;
}

interface BankOption {
    name: string;
    code: string;
}

const POPULAR_NIGERIAN_BANKS: BankOption[] = [
    { name: "Access Bank", code: "044" },
    { name: "Guaranty Trust Bank (GTBank)", code: "058" },
    { name: "First Bank of Nigeria", code: "011" },
    { name: "Zenith Bank", code: "057" },
    { name: "United Bank for Africa (UBA)", code: "033" },
    { name: "Kuda Bank", code: "50211" },
    { name: "OPay", code: "999992" },
    { name: "PalmPay", code: "999991" },
    { name: "Moniepoint MFB", code: "50515" },
    { name: "Fidelity Bank", code: "070" },
    { name: "First City Monument Bank (FCMB)", code: "214" },
    { name: "Stanbic IBTC Bank", code: "221" },
    { name: "Union Bank of Nigeria", code: "032" },
    { name: "Sterling Bank", code: "232" },
    { name: "Wema Bank", code: "035" },
    { name: "Polaris Bank", code: "076" },
    { name: "Ecobank Nigeria", code: "050" },
    { name: "Jaiz Bank", code: "301" },
    { name: "Providus Bank", code: "101" },
    { name: "Taj Bank", code: "302" },
    { name: "Fairmoney MFB", code: "51318" },
    { name: "VFD Microfinance Bank", code: "566" },
];

export default function SettingsPage() {
    const { user, signOut } = useAuth();
    const navigate = useNavigate();

    // An active promoter withdraws commission to a bank account in their name, so the name is
    // locked (BUG-059; the rules refuse a change). Read the promoter status to say so.
    const [nameLocked, setNameLocked] = useState(false);
    useEffect(() => {
        if (!user?.uid) return;
        return onSnapshot(
            doc(db, "promoters", user.uid),
            (snap) => setNameLocked(snap.exists() && snap.data()?.status === "active"),
            () => setNameLocked(false),
        );
    }, [user?.uid]);
    const [searchParams, setSearchParams] = useSearchParams();

    // Sync tab with URL query parameter
    const tabParam = searchParams.get("tab") || "profile";
    const [activeTab, setActiveTab] = useState<string>(tabParam);

    useEffect(() => {
        const param = searchParams.get("tab");
        if (param && ["profile", "banks", ...(REFERRALS_ENABLED ? ["refer"] : []), "account"].includes(param)) {
            setActiveTab(param);
        }
    }, [searchParams]);

    const handleTabChange = (newTab: string) => {
        setActiveTab(newTab);
        setSearchParams({ tab: newTab });
    };

    // -------------------------------------------------------------
    // PROFILE STATE & LOGIC
    // -------------------------------------------------------------
    const [userDoc, setUserDoc] = useState<any>(null);
    const [firstName, setFirstName] = useState("");
    const [lastName, setLastName] = useState("");
    const [email, setEmail] = useState("");
    const [phoneNumber, setPhoneNumber] = useState("");
    const [address, setAddress] = useState("");
    // Address state/city: a state code, and a listed city id or OTHER_CITY with a typed name.
    const [stateCode, setStateCode] = useState("");
    const [cityId, setCityId] = useState("");
    const [otherCity, setOtherCity] = useState("");
    const [savedPlace, setSavedPlace] = useState<{ state: string; city: string; stateCode: string; cityId: string } | null>(null);
    const { regions } = useGeoRegions();
    const region = regions.find((r) => r.code === stateCode);
    const listedCity = region?.cities.find((c) => c.id === cityId);
    const city = cityId === OTHER_CITY ? otherCity.trim() : listedCity?.name || "";
    const [savingProfile, setSavingProfile] = useState(false);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);
    const [photoPreviewURL, setPhotoPreviewURL] = useState<string | null>(null);

    useEffect(() => {
        if (!user?.uid) return;
        const unsub = onSnapshot(doc(db, "users", user.uid), (snap) => {
            if (snap.exists()) {
                const data = snap.data();
                setUserDoc(data);
                setFirstName(data.firstName || user.displayName?.split(" ")[0] || "");
                setLastName(data.lastName || user.displayName?.split(" ").slice(1).join(" ") || "");
                setEmail(data.email || user.email || "");
                setPhoneNumber(data.phoneNumber || user.phoneNumber || "");
                setAddress(data.address || "");
                setSavedPlace({ state: data.state || "", city: data.city || "", stateCode: data.stateCode || "", cityId: data.cityId || "" });
            } else {
                setFirstName(user.displayName?.split(" ")[0] || "");
                setLastName(user.displayName?.split(" ").slice(1).join(" ") || "");
                setEmail(user.email || "");
                setPhoneNumber(user.phoneNumber || "");
            }
        });
        return () => unsub();
    }, [user?.uid]);

    useEffect(() => {
        if (!savedPlace || regions.length === 0) return;
        const savedRegion = regions.find((r) => r.code === savedPlace.stateCode) || matchRegion(regions, savedPlace.state);
        setStateCode(savedRegion?.code || "");
        const savedCity = savedRegion && (savedRegion.cities.find((c) => c.id === savedPlace.cityId) || matchCity(savedRegion, savedPlace.city));
        if (savedCity) {
            setCityId(savedCity.id);
        } else if (savedPlace.city) {
            setCityId(OTHER_CITY);
            setOtherCity(savedPlace.city);
        } else {
            setCityId("");
        }
        setSavedPlace(null);
    }, [savedPlace, regions]);

    const handleSaveProfile = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.uid) return;
        const parsedProfile = profileSchema.safeParse({
            firstName, lastName, phoneNumber, address, city, stateCode, knownStateCodes: regions.map((r) => r.code),
        });
        if (!parsedProfile.success) {
            setErrors(fieldErrors(parsedProfile.error));
            toast.error(parsedProfile.error.issues[0]?.message || "Please check your profile details");
            return;
        }
        setErrors({});
        try {
            setSavingProfile(true);
            const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();

            // Update Firebase Auth profile
            if (auth.currentUser) {
                await updateProfile(auth.currentUser, {
                    displayName: fullName || auth.currentUser.displayName,
                });
            }

            // Update Firestore user document
            await setDoc(
                doc(db, "users", user.uid),
                {
                    firstName: firstName.trim(),
                    lastName: lastName.trim(),
                    phoneNumber: phoneNumber.trim(),
                    address: address.trim(),
                    city: city.trim(),
                    state: region?.name || "",
                    stateCode: region?.code || "",
                    cityId: listedCity?.id || "",
                    updatedAt: serverTimestamp(),
                },
                { merge: true }
            );

            toast.success("Profile updated successfully!");
        } catch (err: any) {
            console.error("Error saving profile:", err);
            toast.error(err.message || "Failed to update profile");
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
            const photoURL = await getDownloadURL(photoRef);

            await updateProfile(auth.currentUser, {
                photoURL,
            });

            await setDoc(
                doc(db, "users", user.uid),
                {
                    photoURL,
                    updatedAt: serverTimestamp(),
                },
                { merge: true }
            );

            setProfilePhotoFile(null);
            setPhotoPreviewURL(null);
            toast.success("Profile photo updated successfully!");
        } catch (err: any) {
            console.error("Error uploading photo:", err);
            toast.error(err.message || "Failed to upload photo");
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

            // Firebase drops a null photoURL from the request, so the account kept the deleted
            // file's link (BUG-068): an empty string clears it.
            await updateProfile(auth.currentUser, {
                photoURL: "",
            });

            await setDoc(
                doc(db, "users", user.uid),
                {
                    photoURL: null,
                    updatedAt: serverTimestamp(),
                },
                { merge: true }
            );

            setProfilePhotoFile(null);
            setPhotoPreviewURL(null);
            toast.success("Profile photo removed");
        } catch (err: any) {
            console.error("Error removing photo:", err);
            toast.error("Failed to remove photo");
        } finally {
            setUploadingPhoto(false);
        }
    };

    // -------------------------------------------------------------
    // SAVED BANKS STATE & LOGIC
    // -------------------------------------------------------------
    const [savedBanks, setSavedBanks] = useState<BankAccount[]>([]);
    const [isAddBankOpen, setIsAddBankOpen] = useState(false);
    const [bankList, setBankList] = useState<BankOption[]>(POPULAR_NIGERIAN_BANKS);
    const [selectedBankCode, setSelectedBankCode] = useState("");
    const [accountNumber, setAccountNumber] = useState("");
    const [resolvedAccountName, setResolvedAccountName] = useState("");
    const [isResolvingAccount, setIsResolvingAccount] = useState(false);
    const [isSavingBank, setIsSavingBank] = useState(false);
    const [setAsDefault, setSetAsDefault] = useState(false);

    // Fetch Nigerian banks from Cloud Function if available
    useEffect(() => {
        let isMounted = true;
        async function fetchBanks() {
            try {
                const getBanksFn = httpsCallable(functions, "getNigerianBanks");
                const res: any = await getBanksFn();
                if (res.data?.banks && Array.isArray(res.data.banks) && res.data.banks.length > 0 && isMounted) {
                    setBankList(res.data.banks);
                }
            } catch (err) {
                // Silently fallback to built-in Nigerian bank list
                console.warn("Using offline bank list fallback");
            }
        }
        fetchBanks();
        return () => { isMounted = false; };
    }, []);

    // Listen to saved bank accounts in real-time
    useEffect(() => {
        if (!user?.uid) return;
        const banksRef = collection(db, "wallets", user.uid, "bankAccounts");
        const unsub = onSnapshot(banksRef, (snap) => {
            const list: BankAccount[] = [];
            snap.forEach((d) => {
                list.push({ id: d.id, ...(d.data() as any) });
            });
            setSavedBanks(list);
        });
        return () => unsub();
    }, [user?.uid]);

    // Auto-resolve account number when 10 digits are typed and a bank is selected
    useEffect(() => {
        const cleanNumber = accountNumber.trim();
        if (cleanNumber.length === 10 && selectedBankCode) {
            let isCancelled = false;
            async function resolve() {
                setIsResolvingAccount(true);
                setResolvedAccountName("");
                try {
                    const resolveFn = httpsCallable(functions, "resolveBankAccount");
                    const res: any = await resolveFn({
                        accountNumber: cleanNumber,
                        bankCode: selectedBankCode,
                    });
                    // The server answers { success, accountName } (BUG-067: this read account_name,
                    // so a name was never shown and the account was saved under the user's own name).
                    const name = res.data?.accountName || res.data?.account_name;
                    if (!isCancelled && name) {
                        setResolvedAccountName(name);
                        toast.success(`Account verified: ${name}`);
                    }
                } catch (err: any) {
                    if (!isCancelled) {
                        setResolvedAccountName("");
                        toast.error(err.message || "Could not verify bank account number");
                    }
                } finally {
                    if (!isCancelled) setIsResolvingAccount(false);
                }
            }
            resolve();
            return () => { isCancelled = true; };
        } else {
            setResolvedAccountName("");
        }
    }, [accountNumber, selectedBankCode]);

    const handleAddBank = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!user?.uid) return;
        const parsedBank = bankSchema.safeParse({ bankCode: selectedBankCode, accountNumber });
        if (!parsedBank.success) {
            setErrors(fieldErrors(parsedBank.error));
            toast.error(parsedBank.error.issues[0]?.message || "Please check the bank details");
            return;
        }
        setErrors({});

        const selectedBank = bankList.find((b) => b.code === selectedBankCode);
        const bankName = selectedBank ? selectedBank.name : "Nigerian Bank";

        try {
            setIsSavingBank(true);
            // Only a name the bank confirmed is saved (as in the seller app); withdrawals check it again.
            if (!resolvedAccountName) {
                toast.error("Wait for the account name to be verified");
                return;
            }
            const finalAccountName = resolvedAccountName;

            const newBankDocRef = doc(collection(db, "wallets", user.uid, "bankAccounts"));
            await setDoc(newBankDocRef, {
                bankName,
                bankCode: selectedBankCode,
                accountNumber: accountNumber.trim(),
                accountName: finalAccountName,
                isDefault: savedBanks.length === 0 || setAsDefault,
                createdAt: serverTimestamp(),
            });

            // If this is set as default, mark others as non-default
            if (setAsDefault && savedBanks.length > 0) {
                for (const b of savedBanks) {
                    if (b.isDefault) {
                        await updateDoc(doc(db, "wallets", user.uid, "bankAccounts", b.id), {
                            isDefault: false,
                        });
                    }
                }
            }

            toast.success("Bank account added successfully!");
            setSelectedBankCode("");
            setAccountNumber("");
            setResolvedAccountName("");
            setSetAsDefault(false);
            setIsAddBankOpen(false);
        } catch (err: any) {
            console.error("Error adding bank:", err);
            toast.error(err.message || "Failed to save bank account");
        } finally {
            setIsSavingBank(false);
        }
    };

    const handleDeleteBank = async (bankId: string) => {
        if (!user?.uid) return;
        try {
            await deleteDoc(doc(db, "wallets", user.uid, "bankAccounts", bankId));
            toast.success("Bank account removed");
        } catch (err: any) {
            toast.error(err.message || "Failed to remove bank account");
        }
    };

    const handleSetDefaultBank = async (bankId: string) => {
        if (!user?.uid) return;
        try {
            for (const b of savedBanks) {
                await updateDoc(doc(db, "wallets", user.uid, "bankAccounts", b.id), {
                    isDefault: b.id === bankId,
                });
            }
            toast.success("Default bank account updated");
        } catch (err: any) {
            toast.error("Failed to update default bank");
        }
    };

    // -------------------------------------------------------------
    // REFER & EARN STATE & LOGIC
    // -------------------------------------------------------------
    const referralCode =
        userDoc?.referralCode ||
        `EB-${user?.uid ? user.uid.substring(0, 6).toUpperCase() : "EAZY"}`;
    const [copiedCode, setCopiedCode] = useState(false);
    const [copiedLink, setCopiedLink] = useState(false);

    const shareUrl = `${window.location.origin}/sign-up?ref=${referralCode}`;

    const handleCopyCode = async () => {
        try {
            await navigator.clipboard.writeText(referralCode);
            setCopiedCode(true);
            toast.success("Referral code copied to clipboard!");
            setTimeout(() => setCopiedCode(false), 2500);
        } catch {
            toast.error("Failed to copy code");
        }
    };

    const handleShare = async () => {
        if (navigator.share) {
            try {
                await navigator.share({
                    title: "Join me on EazyBuka!",
                    text: `Sign up on EazyBuka with my referral code ${referralCode} and enjoy seamless artisan bookings, courses, and ticketing!`,
                    url: shareUrl,
                });
                return;
            } catch (err) {
                // User cancelled or share failed, fallback to copy
            }
        }
        try {
            await navigator.clipboard.writeText(shareUrl);
            setCopiedLink(true);
            toast.success("Referral link copied to clipboard!");
            setTimeout(() => setCopiedLink(false), 2500);
        } catch {
            toast.error("Failed to copy link");
        }
    };

    // -------------------------------------------------------------
    // ACCOUNT SETTINGS & SECURITY STATE & LOGIC
    // -------------------------------------------------------------
    const [updatingLocation, setUpdatingLocation] = useState(false);
    const [sendingResetEmail, setSendingResetEmail] = useState(false);
    const [deleteReason, setDeleteReason] = useState("");
    const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);

    const handleUpdateLocation = async () => {
        if (!navigator.geolocation) {
            toast.error("Geolocation is not supported by your browser");
            return;
        }
        setUpdatingLocation(true);
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                if (!user?.uid) return;
                try {
                    const { latitude, longitude, accuracy } = pos.coords;
                    await updateDoc(doc(db, "users", user.uid), {
                        location: { latitude, longitude, accuracy },
                        locationEnabled: true,
                        locationUpdatedAt: serverTimestamp(),
                    });
                    toast.success("Location coordinates updated successfully!");
                } catch (err: any) {
                    toast.error("Failed to save updated location");
                } finally {
                    setUpdatingLocation(false);
                }
            },
            (err) => {
                setUpdatingLocation(false);
                if (err.code === err.PERMISSION_DENIED) {
                    toast.error("Location permission denied. Please allow location in your browser settings.");
                } else {
                    toast.error("Unable to retrieve location. Please try again.");
                }
            },
            { enableHighAccuracy: true, timeout: 15000 }
        );
    };

    const handleSendPasswordReset = async () => {
        if (!user?.email) {
            toast.error("No registered email address found for this account");
            return;
        }
        try {
            setSendingResetEmail(true);
            // The same branded, rate-limited email as Forgot Password (this used Firebase's plain
            // default email from a firebaseapp.com address).
            await httpsCallable<{ email: string }, { success: boolean }>(functions, "sendPasswordResetLink")({ email: user.email });
            toast.success(`Password reset link sent to ${user.email}. Please check your inbox.`);
        } catch (err: any) {
            toast.error(err.message || "Failed to send password reset email");
        } finally {
            setSendingResetEmail(false);
        }
    };

    // BUG-069 (NDPA): this used to only sign the customer out. Now it records a deletion
    // request; EazyBuka settles anything outstanding and deletes the account within 30 days,
    // emailing the customer at each step (functions/src/account-deletion.ts).
    const [requestingDeletion, setRequestingDeletion] = useState(false);
    const handleDeleteAccount = async () => {
        try {
            setRequestingDeletion(true);
            const res = await httpsCallable<{ reason: string | null }, { status: string; respondBy: number }>(functions, "requestAccountDeletion")({
                reason: deleteReason || null,
            });
            setIsDeleteDialogOpen(false);
            const by = new Date(res.data.respondBy).toLocaleDateString("en-NG", { day: "numeric", month: "long", year: "numeric" });
            toast.success(`Deletion requested. We'll delete your account by ${by} and email you.`);
            await signOut();
            navigate("/sign-in", { replace: true });
        } catch (err: any) {
            toast.error(err?.message || "We couldn't send your request. Please try again.");
        } finally {
            setRequestingDeletion(false);
        }
    };

    const userInitials =
        (firstName ? firstName[0] : "") + (lastName ? lastName[0] : "") ||
        (user?.displayName ? user.displayName.slice(0, 2) : "U");

    return (
        <div className="w-full flex flex-col gap-6 pb-20 px-2.5 sm:px-4 md:px-6">
            <Header
                leftSide={
                    <div>
                        <h1 className="text-2xl font-bold text-gray-900">Account Settings</h1>
                        <p className="text-sm text-gray-500">Manage your profile, saved bank accounts, referrals, and security.</p>
                    </div>
                }
            />

            <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
                <TabsList className="w-full justify-start overflow-x-auto scrollbar-hide border-b bg-transparent p-0 h-auto gap-2 rounded-none mb-6">
                    <TabsTrigger
                        value="profile"
                        className="data-[state=active]:bg-[#FFDB58] data-[state=active]:text-gray-950 font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100/70 rounded-lg px-4 py-2.5 flex items-center gap-2 text-sm transition-all shadow-none border border-transparent data-[state=active]:border-[#FFDB58] data-[state=active]:shadow-xs"
                    >
                        <UserIcon className="h-4 w-4" />
                        <span>Profile Information</span>
                    </TabsTrigger>

                    <TabsTrigger
                        value="banks"
                        className="data-[state=active]:bg-[#FFDB58] data-[state=active]:text-gray-950 font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100/70 rounded-lg px-4 py-2.5 flex items-center gap-2 text-sm transition-all shadow-none border border-transparent data-[state=active]:border-[#FFDB58] data-[state=active]:shadow-xs"
                    >
                        <Landmark className="h-4 w-4" />
                        <span>Saved Banks</span>
                        {savedBanks.length > 0 && (
                            <span className="ml-1 px-1.5 py-0.5 rounded-full text-xs bg-black/10 font-bold">
                                {savedBanks.length}
                            </span>
                        )}
                    </TabsTrigger>

                    {REFERRALS_ENABLED && <TabsTrigger
                        value="refer"
                        className="data-[state=active]:bg-[#FFDB58] data-[state=active]:text-gray-950 font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100/70 rounded-lg px-4 py-2.5 flex items-center gap-2 text-sm transition-all shadow-none border border-transparent data-[state=active]:border-[#FFDB58] data-[state=active]:shadow-xs"
                    >
                        <Gift className="h-4 w-4" />
                        <span>Refer & Earn</span>
                    </TabsTrigger>}

                    <TabsTrigger
                        value="account"
                        className="data-[state=active]:bg-[#FFDB58] data-[state=active]:text-gray-950 font-semibold text-gray-600 hover:text-gray-900 hover:bg-gray-100/70 rounded-lg px-4 py-2.5 flex items-center gap-2 text-sm transition-all shadow-none border border-transparent data-[state=active]:border-[#FFDB58] data-[state=active]:shadow-xs"
                    >
                        <Shield className="h-4 w-4" />
                        <span>Account & Security</span>
                    </TabsTrigger>
                </TabsList>

                {/* ========================================================= */}
                {/* TAB 1: PROFILE INFORMATION */}
                {/* ========================================================= */}
                <TabsContent value="profile" className="outline-none">
                    <Card className="border shadow-xs">
                        <CardHeader>
                            <CardTitle className="text-xl">Profile Details</CardTitle>
                            <CardDescription>
                                Update your personal details, contact information, and delivery address.
                            </CardDescription>
                        </CardHeader>
                        <CardContent>
                            <form onSubmit={handleSaveProfile} className="space-y-6 max-w-2xl">
                                {/* Avatar Hero */}
                                {/* On phones the buttons drop to their own row instead of squeezing the name and email. */}
                                <div className="flex flex-wrap items-center gap-4 p-4 rounded-xl bg-gray-50 border border-gray-100">
                                    <div className="w-16 h-16 shrink-0 rounded-full bg-primary/20 text-black flex items-center justify-center font-bold text-xl uppercase ring-2 ring-primary/40 overflow-hidden">
                                        {user?.photoURL ? (
                                            <img
                                                src={user.photoURL}
                                                alt="Profile"
                                                className="w-full h-full object-cover"
                                            />
                                        ) : (
                                            userInitials
                                        )}
                                    </div>
                                    <div className="space-y-1 flex-1 min-w-0">
                                        <p className="font-semibold text-gray-900 truncate">
                                            {firstName || lastName
                                                ? `${firstName} ${lastName}`
                                                : user?.displayName || "EazyBuka Member"}
                                        </p>
                                        <p className="text-xs text-gray-500 flex items-center gap-1.5 min-w-0">
                                            <Mail className="h-3.5 w-3.5 shrink-0" />
                                            <span className="truncate">{user?.email || "No email linked"}</span>
                                        </p>
                                        <Badge variant="outline" className="text-[10px] bg-white text-green-700 border-green-200">
                                            Active Client
                                        </Badge>
                                    </div>
                                    <div className="flex gap-2 w-full sm:w-auto [&>button]:flex-1 sm:[&>button]:flex-none">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            onClick={() => document.getElementById("photo-input")?.click()}
                                            disabled={uploadingPhoto}
                                            className="h-8 gap-1"
                                        >
                                            <Upload className="w-3.5 h-3.5" />
                                            <span className="text-xs">Change</span>
                                        </Button>
                                        {user?.photoURL && (
                                            <Button
                                                type="button"
                                                variant="destructive"
                                                size="sm"
                                                onClick={handleRemovePhoto}
                                                disabled={uploadingPhoto}
                                                className="h-8 gap-1 bg-red-600 hover:bg-red-700"
                                            >
                                                <X className="w-3.5 h-3.5" />
                                                <span className="text-xs">Remove</span>
                                            </Button>
                                        )}
                                    </div>
                                    <input
                                        id="photo-input"
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={(e) => e.target.files?.[0] && handlePhotoSelect(e.target.files[0])}
                                        disabled={uploadingPhoto}
                                    />
                                </div>

                                {/* Photo Upload Section */}
                                {photoPreviewURL && (
                                    <div className="p-4 rounded-xl bg-amber-50/60 border border-amber-200 space-y-3">
                                        <div className="flex items-start gap-3">
                                            <div className="w-20 h-20 rounded-lg overflow-hidden border-2 border-amber-300 bg-white shrink-0">
                                                <img
                                                    src={photoPreviewURL}
                                                    alt="Preview"
                                                    className="w-full h-full object-cover"
                                                />
                                            </div>
                                            <div className="flex-1 space-y-2">
                                                <p className="text-sm font-semibold text-gray-900">
                                                    New Profile Photo
                                                </p>
                                                <p className="text-xs text-gray-600">
                                                    Providers see this to verify your identity and accept your service request.
                                                </p>
                                                <div className="flex flex-wrap gap-2 pt-2">
                                                    <Button
                                                        type="button"
                                                        size="sm"
                                                        onClick={handleUploadPhoto}
                                                        disabled={uploadingPhoto}
                                                        className="h-8 text-xs bg-primary text-black hover:bg-primary/90"
                                                    >
                                                        {uploadingPhoto ? (
                                                            <>
                                                                <MiniSpinner size="xs" className="mr-1" />
                                                                Uploading...
                                                            </>
                                                        ) : (
                                                            <>
                                                                <Check className="w-3 h-3 mr-1" />
                                                                Save Photo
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
                                                        className="h-8 text-xs"
                                                    >
                                                        Cancel
                                                    </Button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="firstName">First Name</Label>
                                        <Input
                                            id="firstName"
                                            value={firstName}
                                            disabled={nameLocked}
                                            onChange={(e) => setFirstName(e.target.value)}
                                            placeholder="e.g. Samuel"
                                            required
                                        />
                                        {errors.firstName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.firstName}</p>}
                                    </div>
                                    <div className="space-y-2">
                                        <Label htmlFor="lastName">Last Name</Label>
                                        <Input
                                            id="lastName"
                                            value={lastName}
                                            disabled={nameLocked}
                                            onChange={(e) => setLastName(e.target.value)}
                                            placeholder="e.g. Adebayo"
                                            required
                                        />
                                        {errors.lastName && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.lastName}</p>}
                                    </div>
                                </div>
                                {nameLocked && (
                                    <p className="text-[11px] text-slate-500 -mt-2">
                                        Your name is locked while you're an active promoter: commission is paid only to a bank account in this name. To correct it, contact EazyBuka support.
                                    </p>
                                )}

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="email">Email Address</Label>
                                        <div className="relative">
                                            <Input
                                                id="email"
                                                type="email"
                                                value={email}
                                                disabled
                                                className="bg-gray-50 text-gray-500 cursor-not-allowed pr-10"
                                            />
                                            <Mail className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                        </div>
                                        <p className="text-[11px] text-gray-400">
                                            Email is linked to your authentication account.
                                        </p>
                                    </div>

                                    <div className="space-y-2">
                                        <Label htmlFor="phone">Phone Number</Label>
                                        <div className="relative">
                                            <Input
                                                id="phone"
                                                type="tel"
                                                value={phoneNumber}
                                                onChange={(e) => setPhoneNumber(e.target.value)}
                                                placeholder="+234..."
                                            />
                                            <Phone className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                        </div>
                                        {errors.phoneNumber && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.phoneNumber}</p>}
                                    </div>
                                </div>

                                <div className="space-y-2">
                                    <Label htmlFor="address">Delivery / Home Address</Label>
                                    <div className="relative">
                                        <Input
                                            id="address"
                                            value={address}
                                            onChange={(e) => setAddress(e.target.value)}
                                            placeholder="e.g. 14 Admiralty Way, Lekki Phase 1"
                                        />
                                        <Home className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                                    </div>
                                    {errors.address && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.address}</p>}
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <div className="space-y-2">
                                        <Label htmlFor="state">State</Label>
                                        <select
                                            id="state"
                                            value={stateCode}
                                            onChange={(e) => {
                                                setStateCode(e.target.value);
                                                setCityId("");
                                                setOtherCity("");
                                            }}
                                            className="w-full h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs cursor-pointer"
                                        >
                                            <option value="">-- Select state --</option>
                                            {regions.map((r) => <option key={r.code} value={r.code}>{r.name}</option>)}
                                        </select>
                                        {errors.stateCode && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.stateCode}</p>}
                                    </div>

                                    <div className="space-y-2">
                                        <Label htmlFor="city">City / LGA</Label>
                                        <select
                                            id="city"
                                            value={cityId}
                                            onChange={(e) => setCityId(e.target.value)}
                                            disabled={!region}
                                            className="w-full h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-xs cursor-pointer disabled:opacity-50"
                                        >
                                            <option value="">-- Select city --</option>
                                            {region?.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                                            <option value={OTHER_CITY}>Other (type it)</option>
                                        </select>
                                        {cityId === OTHER_CITY && (
                                            <Input
                                                value={otherCity}
                                                onChange={(e) => setOtherCity(e.target.value)}
                                                placeholder="Your city or LGA"
                                            />
                                        )}
                                        {errors.city && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.city}</p>}
                                    </div>
                                </div>

                                <div className="pt-2">
                                    <Button
                                        type="submit"
                                        disabled={savingProfile}
                                        className="bg-primary text-black hover:bg-primary/90 font-medium px-8"
                                    >
                                        {savingProfile ? (
                                            <>
                                                <MiniSpinner size="sm" className="mr-2" />
                                                Saving Changes...
                                            </>
                                        ) : (
                                            "Save Profile Changes"
                                        )}
                                    </Button>
                                </div>
                            </form>
                        </CardContent>
                    </Card>
                </TabsContent>

                {/* ========================================================= */}
                {/* TAB 2: SAVED BANKS */}
                {/* ========================================================= */}
                <TabsContent value="banks" className="outline-none space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-xl font-semibold text-gray-900">Saved Bank Accounts</h2>
                            <p className="text-sm text-gray-500">
                                Link your Nigerian bank accounts for refunds, withdrawals, and fast settlements.
                            </p>
                        </div>

                        <Sheet open={isAddBankOpen} onOpenChange={setIsAddBankOpen}>
                            <SheetTrigger asChild>
                                <Button className="bg-primary text-black hover:bg-primary/90 gap-2">
                                    <Plus className="h-4 w-4" />
                                    <span>Add Bank Account</span>
                                </Button>
                            </SheetTrigger>
                            <SheetContent className="overflow-y-auto w-full sm:max-w-md">
                                <SheetHeader>
                                    <SheetTitle className="text-xl">Add Bank Account</SheetTitle>
                                    <SheetDescription>
                                        Enter your 10-digit NUBAN account number. We will verify your account name automatically.
                                    </SheetDescription>
                                </SheetHeader>

                                <form onSubmit={handleAddBank} className="space-y-5 py-6">
                                    <div className="space-y-2">
                                        <Label>Select Bank</Label>
                                        <Select
                                            value={selectedBankCode}
                                            onValueChange={(val) => {
                                                setSelectedBankCode(val);
                                                setResolvedAccountName("");
                                            }}
                                        >
                                            <SelectTrigger className="w-full">
                                                <SelectValue placeholder="--- Select Nigerian Bank ---" />
                                            </SelectTrigger>
                                            <SelectContent className="max-h-72">
                                                <SelectGroup>
                                                    {bankList.map((bank) => (
                                                        <SelectItem key={bank.code} value={bank.code}>
                                                            {bank.name}
                                                        </SelectItem>
                                                    ))}
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </div>

                                    <div className="space-y-2">
                                        <Label>10-Digit Account Number</Label>
                                        <div className="relative">
                                            <Input
                                                maxLength={10}
                                                type="text"
                                                pattern="[0-9]*"
                                                value={accountNumber}
                                                onChange={(e) => {
                                                    const val = e.target.value.replace(/\D/g, "").slice(0, 10);
                                                    setAccountNumber(val);
                                                }}
                                                placeholder="e.g. 0123456789"
                                                className="tracking-widest font-mono text-base pr-10"
                                                required
                                            />
                                            {isResolvingAccount && (
                                                <MiniSpinner size="xs" className="absolute right-3 top-1/2 -translate-y-1/2" />
                                            )}
                                            {!isResolvingAccount && resolvedAccountName && (
                                                <CheckCircle2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 text-green-600" />
                                            )}
                                        </div>
                                        {errors.accountNumber && <p className="text-[11px] font-semibold text-red-600 mt-1">{errors.accountNumber}</p>}
                                    </div>

                                    {/* Verified Account Name Badge */}
                                    {resolvedAccountName && (
                                        <div className="p-3 bg-green-50 border border-green-200 rounded-lg flex items-center gap-2">
                                            <CheckCircle2 className="h-4 w-4 text-green-600 shrink-0" />
                                            <div className="text-xs">
                                                <p className="font-semibold text-green-900 uppercase">
                                                    {resolvedAccountName}
                                                </p>
                                                <p className="text-green-700">Verified Account Name</p>
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex items-center space-x-2 pt-2">
                                        <input
                                            type="checkbox"
                                            id="defaultCheck"
                                            checked={setAsDefault}
                                            onChange={(e) => setSetAsDefault(e.target.checked)}
                                            className="rounded border-gray-300 text-primary focus:ring-primary h-4 w-4"
                                        />
                                        <Label htmlFor="defaultCheck" className="text-sm font-normal cursor-pointer">
                                            Set as default payout account
                                        </Label>
                                    </div>

                                    <SheetFooter className="flex-col gap-2 sm:flex-col pt-4">
                                        <Button
                                            type="submit"
                                            disabled={isSavingBank || isResolvingAccount || accountNumber.length !== 10 || !selectedBankCode || !resolvedAccountName}
                                            className="w-full bg-primary text-black hover:bg-primary/90"
                                        >
                                            {isSavingBank ? (
                                                <>
                                                    <MiniSpinner size="sm" className="mr-2" />
                                                    Saving Account...
                                                </>
                                            ) : (
                                                "Save Bank Account"
                                            )}
                                        </Button>
                                        <SheetClose asChild>
                                            <Button variant="outline" className="w-full">
                                                Cancel
                                            </Button>
                                        </SheetClose>
                                    </SheetFooter>
                                </form>
                            </SheetContent>
                        </Sheet>
                    </div>

                    {/* Bank Accounts Grid */}
                    {savedBanks.length === 0 ? (
                        <Card className="border border-dashed py-12 text-center">
                            <CardContent className="flex flex-col items-center justify-center space-y-3">
                                <div className="p-3 bg-primary/10 rounded-full text-primary">
                                    <Landmark className="h-8 w-8" />
                                </div>
                                <h3 className="font-semibold text-base text-gray-900">No bank accounts added yet</h3>
                                <p className="text-sm text-gray-500 max-w-sm">
                                    Add your Nigerian bank details so you can receive refunds or withdrawals directly to your account.
                                </p>
                                <Button
                                    onClick={() => setIsAddBankOpen(true)}
                                    variant="outline"
                                    className="mt-2 border-primary text-black hover:bg-primary/10"
                                >
                                    Add Your First Bank
                                </Button>
                            </CardContent>
                        </Card>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {savedBanks.map((bank) => (
                                <Card
                                    key={bank.id}
                                    className={`relative border transition-all ${
                                        bank.isDefault ? "border-primary/80 ring-1 ring-primary/40 bg-amber-50/20" : "border-gray-200 hover:border-gray-300"
                                    }`}
                                >
                                    <CardContent className="p-5 flex flex-col justify-between h-full gap-4">
                                        <div className="flex items-start justify-between gap-2">
                                            <div className="flex items-center gap-3">
                                                <div className="w-10 h-10 rounded-xl bg-gray-100 flex items-center justify-center text-gray-700">
                                                    <Landmark className="h-5 w-5" />
                                                </div>
                                                <div>
                                                    <h4 className="font-semibold text-gray-900 text-sm">{bank.bankName}</h4>
                                                    <p className="text-xs text-gray-500 font-mono tracking-wider">
                                                        •••• {bank.accountNumber.slice(-4)}
                                                    </p>
                                                </div>
                                            </div>

                                            {bank.isDefault && (
                                                <Badge className="bg-primary text-black hover:bg-primary text-[10px] font-medium">
                                                    Default
                                                </Badge>
                                            )}
                                        </div>

                                        <div className="space-y-1 bg-gray-50/80 p-2.5 rounded-lg border border-gray-100 text-xs">
                                            <p className="text-gray-400 font-medium">Account Name</p>
                                            <p className="font-semibold text-gray-800 uppercase tracking-wide">
                                                {bank.accountName}
                                            </p>
                                        </div>

                                        <div className="flex items-center justify-between pt-1 border-t border-gray-100">
                                            {!bank.isDefault ? (
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    onClick={() => handleSetDefaultBank(bank.id)}
                                                    className="text-xs text-gray-600 hover:text-black h-8 px-2"
                                                >
                                                    Make Default
                                                </Button>
                                            ) : (
                                                <span className="text-xs text-green-700 flex items-center gap-1 font-medium">
                                                    <Check className="h-3 w-3" /> Default Account
                                                </span>
                                            )}

                                            <Button
                                                variant="ghost"
                                                size="sm"
                                                onClick={() => handleDeleteBank(bank.id)}
                                                className="text-xs text-red-600 hover:text-red-700 hover:bg-red-50 h-8 px-2 gap-1"
                                            >
                                                <Trash2 className="h-3.5 w-3.5" />
                                                Remove
                                            </Button>
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    )}
                </TabsContent>

                {/* ========================================================= */}
                {/* TAB 3: REFER & EARN */}
                {/* ========================================================= */}
                {REFERRALS_ENABLED && <TabsContent value="refer" className="outline-none space-y-6">
                    {/* Hero Banner */}
                    <Card className="border-0 bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-300 text-black overflow-hidden shadow-sm">
                        <CardContent className="p-6 md:p-8 flex flex-col md:flex-row items-center justify-between gap-6">
                            <div className="space-y-3 max-w-xl text-center md:text-left">
                                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/10 text-xs font-semibold">
                                    <Sparkles className="h-3.5 w-3.5" />
                                    EazyBuka Referral Program
                                </div>
                                <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
                                    Invite Friends & Earn Rewards
                                </h2>
                                <p className="text-sm text-black/80">
                                    Share your unique code with colleagues and friends. When they register and make their first booking, both of you earn instant wallet bonuses!
                                </p>
                            </div>

                            <div className="w-24 h-24 md:w-32 md:h-32 bg-white/30 rounded-2xl flex items-center justify-center backdrop-blur-xs shrink-0 shadow-inner">
                                <Gift className="h-12 w-12 md:h-16 md:w-16 text-black" />
                            </div>
                        </CardContent>
                    </Card>

                    {/* Referral Code & Share Section */}
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                        <Card className="md:col-span-2 border">
                            <CardHeader>
                                <CardTitle className="text-lg">Your Unique Referral Code</CardTitle>
                                <CardDescription>
                                    Share this code with your contacts or send them your direct invitation link.
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-6">
                                {/* Code Box */}
                                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                                    <div className="flex-1 bg-gray-50 border-2 border-dashed border-gray-300 rounded-xl px-4 py-3 flex items-center justify-between font-mono text-xl font-bold tracking-widest text-gray-800">
                                        <span>{referralCode}</span>
                                        <Button
                                            type="button"
                                            size="sm"
                                            variant="ghost"
                                            onClick={handleCopyCode}
                                            className="h-8 gap-1 text-xs"
                                        >
                                            {copiedCode ? (
                                                <>
                                                    <Check className="h-4 w-4 text-green-600" />
                                                    <span className="text-green-600">Copied</span>
                                                </>
                                            ) : (
                                                <>
                                                    <Copy className="h-4 w-4" />
                                                    <span>Copy</span>
                                                </>
                                            )}
                                        </Button>
                                    </div>

                                    <Button
                                        onClick={handleShare}
                                        className="bg-primary text-black hover:bg-primary/90 gap-2 h-12 px-6"
                                    >
                                        <Share2 className="h-4 w-4" />
                                        <span>{copiedLink ? "Link Copied!" : "Share Referral Link"}</span>
                                    </Button>
                                </div>

                                {/* How it works */}
                                <div className="space-y-3 pt-4 border-t border-gray-100">
                                    <h4 className="text-xs font-semibold text-gray-500 uppercase tracking-wider">
                                        How It Works
                                    </h4>
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-gray-600">
                                        <div className="p-3 bg-gray-50 rounded-lg space-y-1">
                                            <p className="font-semibold text-gray-900">1. Share your link</p>
                                            <p>Send your code or registration link to friends and family.</p>
                                        </div>
                                        <div className="p-3 bg-gray-50 rounded-lg space-y-1">
                                            <p className="font-semibold text-gray-900">2. Friend joins</p>
                                            <p>They create an account and complete their first service booking.</p>
                                        </div>
                                        <div className="p-3 bg-gray-50 rounded-lg space-y-1">
                                            <p className="font-semibold text-gray-900">3. Both earn</p>
                                            <p>Bonus wallet funds are credited directly to both of your wallets!</p>
                                        </div>
                                    </div>
                                </div>
                            </CardContent>
                        </Card>

                        {/* Referral Stats Card */}
                        <Card className="border">
                            <CardHeader>
                                <CardTitle className="text-lg">Referral Stats</CardTitle>
                                <CardDescription>Track your invites & rewards</CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="p-4 bg-gray-50 rounded-xl space-y-1">
                                    <p className="text-xs text-gray-500">Friends Referred</p>
                                    <p className="text-2xl font-bold text-gray-900">
                                        {userDoc?.referralCount || 0}
                                    </p>
                                </div>

                                <div className="p-4 bg-gray-50 rounded-xl space-y-1">
                                    <p className="text-xs text-gray-500">Bonuses Earned</p>
                                    <p className="text-2xl font-bold text-green-600">
                                        ₦{(userDoc?.referralEarnings || 0).toLocaleString()}
                                    </p>
                                </div>

                                <Button
                                    variant="outline"
                                    onClick={() => navigate("/wallet")}
                                    className="w-full text-xs"
                                >
                                    View in Wallet
                                </Button>
                            </CardContent>
                        </Card>
                    </div>
                </TabsContent>}

                {/* ========================================================= */}
                {/* TAB 4: ACCOUNT & SECURITY */}
                {/* ========================================================= */}
                <TabsContent value="account" className="outline-none space-y-6">
                    {/* Location Card */}
                    <Card className="border">
                        <CardHeader>
                            <CardTitle className="text-lg flex items-center gap-2">
                                <MapPin className="h-5 w-5 text-primary" />
                                Location & Geolocation
                            </CardTitle>
                            <CardDescription>
                                We use your GPS location to match you with nearby artisans, verified service providers, and field experts in real-time.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4 max-w-xl">
                            <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                    <p className="text-xs text-gray-500 font-medium">Current Status</p>
                                    <p className="text-sm font-semibold text-gray-800">
                                        {userDoc?.location?.latitude && userDoc?.location?.longitude
                                            ? `Lat: ${userDoc.location.latitude.toFixed(4)}, Long: ${userDoc.location.longitude.toFixed(4)}`
                                            : "No GPS coordinates recorded"}
                                    </p>
                                    <p className="text-[11px] text-gray-400 mt-0.5">
                                        {userDoc?.locationEnabled
                                            ? "Location access is active"
                                            : "Enable location for precision booking"}
                                    </p>
                                </div>

                                <Button
                                    type="button"
                                    onClick={handleUpdateLocation}
                                    disabled={updatingLocation}
                                    className="bg-primary text-black hover:bg-primary/90 gap-2 shrink-0"
                                >
                                    {updatingLocation ? (
                                        <>
                                            <MiniSpinner size="sm" />
                                            <span>Acquiring GPS...</span>
                                        </>
                                    ) : (
                                        <>
                                            <MapPin className="h-4 w-4" />
                                            <span>Update Current Location</span>
                                        </>
                                    )}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Password & Security Card */}
                    <Card className="border">
                        <CardHeader>
                            <CardTitle className="text-lg flex items-center gap-2">
                                <KeyRound className="h-5 w-5 text-primary" />
                                Password & Security
                            </CardTitle>
                            <CardDescription>
                                Keep your account safe. Send a secure password reset link directly to your verified email.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="space-y-4 max-w-xl">
                            <div className="p-4 bg-gray-50 rounded-xl border border-gray-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                                <div>
                                    <p className="text-sm font-semibold text-gray-800">Reset Password</p>
                                    <p className="text-xs text-gray-500">
                                        A secure reset link will be sent to {user?.email || "your registered email"}
                                    </p>
                                </div>

                                <Button
                                    type="button"
                                    variant="outline"
                                    onClick={handleSendPasswordReset}
                                    disabled={sendingResetEmail}
                                    className="shrink-0"
                                >
                                    {sendingResetEmail ? (
                                        <>
                                            <MiniSpinner size="sm" className="mr-2" />
                                            Sending...
                                        </>
                                    ) : (
                                        "Send Reset Link"
                                    )}
                                </Button>
                            </div>
                        </CardContent>
                    </Card>

                    {/* Danger Zone */}
                    <Card className="border border-red-200 bg-red-50/20">
                        <CardHeader>
                            <CardTitle className="text-lg text-red-600 flex items-center gap-2">
                                <AlertTriangle className="h-5 w-5 text-red-600" />
                                Danger Zone
                            </CardTitle>
                            <CardDescription className="text-red-900/70">
                                Actions here are sensitive. Deleting or closing your session removes active credentials.
                            </CardDescription>
                        </CardHeader>
                        <CardContent className="max-w-xl">
                            <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
                                <DialogTrigger asChild>
                                    <Button variant="destructive" className="bg-red-600 hover:bg-red-700">
                                        Delete Account
                                    </Button>
                                </DialogTrigger>
                                <DialogContent className="sm:max-w-md">
                                    <DialogHeader>
                                        <DialogTitle className="text-red-600 flex items-center gap-2">
                                            <AlertTriangle className="h-5 w-5 text-red-600" />
                                            Are you sure you want to delete your account?
                                        </DialogTitle>
                                        <DialogDescription className="text-sm text-gray-600 pt-2">
                                            We'll delete your account within 30 days and email you when it's done. First we settle anything outstanding, like money in your wallet or an order in progress. Your name, contact details, address, photos, ID documents and saved bank accounts are erased; payment and order records the law requires us to keep are kept without your personal details. You'll be signed out now.
                                        </DialogDescription>
                                    </DialogHeader>

                                    <div className="space-y-3 py-3">
                                        <Label className="text-xs font-semibold text-gray-700">
                                            Please tell us why you are leaving (Optional):
                                        </Label>
                                        <RadioGroup value={deleteReason} onValueChange={setDeleteReason} className="space-y-2">
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="no_longer_needed" id="r1" />
                                                <Label htmlFor="r1" className="text-xs font-normal cursor-pointer">
                                                    I no longer need this service
                                                </Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="alternative" id="r2" />
                                                <Label htmlFor="r2" className="text-xs font-normal cursor-pointer">
                                                    I switched to another platform
                                                </Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="privacy" id="r3" />
                                                <Label htmlFor="r3" className="text-xs font-normal cursor-pointer">
                                                    Privacy or security concerns
                                                </Label>
                                            </div>
                                            <div className="flex items-center space-x-2">
                                                <RadioGroupItem value="other" id="r4" />
                                                <Label htmlFor="r4" className="text-xs font-normal cursor-pointer">
                                                    Other reasons
                                                </Label>
                                            </div>
                                        </RadioGroup>
                                    </div>

                                    <DialogFooter className="gap-2 sm:gap-0">
                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={() => setIsDeleteDialogOpen(false)}
                                        >
                                            Cancel
                                        </Button>
                                        <Button
                                            type="button"
                                            variant="destructive"
                                            onClick={handleDeleteAccount}
                                            disabled={requestingDeletion}
                                            className="bg-red-600 hover:bg-red-700"
                                        >
                                            {requestingDeletion ? "Sending request..." : "Request account deletion"}
                                        </Button>
                                    </DialogFooter>
                                </DialogContent>
                            </Dialog>
                        </CardContent>
                    </Card>
                </TabsContent>
            </Tabs>
        </div>
    );
}
