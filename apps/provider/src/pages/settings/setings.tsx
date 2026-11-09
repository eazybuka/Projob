import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Label} from "@/components/ui/label.tsx";
import {Input} from "@/components/ui/input.tsx";
import {useState, useEffect} from "react";
import {Button} from "@/components/ui/button.tsx";
import {useAuth} from "@/context/auth-context.tsx";
import {auth, db, storage} from "@/config/firebase.ts";
import {doc, getDoc, updateDoc, setDoc, GeoPoint, serverTimestamp} from "firebase/firestore";
import {toast} from "sonner";
import { imageFile } from "@/lib/validation";
import {ref, uploadBytes, getDownloadURL, deleteObject} from "firebase/storage";
import {updateProfile} from "firebase/auth";
import { FirebaseError } from "firebase/app";
import {MiniSpinner} from "@/components/ui/mini-spinner";
import {getAccuratePosition} from "@/lib/geolocation.ts";
import {reverseGeocode} from "@/lib/utils.ts";
import {saveStoreName, storeNameError, STORE_NAME_MAX} from "@/lib/store-name";
import {Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {StatusBadge} from "@/components/ui/table.tsx";
import {useNavigate} from "react-router-dom";
import {GoLocation} from "react-icons/go";
import {FaEyeSlash, FaPaste} from "react-icons/fa6";
import {Upload, X, Image as ImageIcon, Check} from "lucide-react";
import {
    Sheet,
    SheetClose,
    SheetContent,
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

function SettingsPage() {
    const { user } = useAuth();
    const[statusFilter, setStatusFilter] = useState<string>("all");
    const [currentAddress, setCurrentAddress] = useState<string>("");
    const [currentCoords, setCurrentCoords] = useState<{ lat: number; lng: number } | null>(null);
    const [updatingLocation, setUpdatingLocation] = useState(false);
    const navigate = useNavigate();

    // Profile photo state
    const [profilePhotoFile, setProfilePhotoFile] = useState<File | null>(null);
    const [uploadingPhoto, setUploadingPhoto] = useState(false);
    // Marketplace store name (users/{uid}.businessName), shown on every listing.
    const [storeName, setStoreName] = useState("");
    const [savedStoreName, setSavedStoreName] = useState("");
    const [savingStoreName, setSavingStoreName] = useState(false);

    useEffect(() => {
        if (!user?.uid) return;
        getDoc(doc(db, "users", user.uid))
            .then((snap) => {
                const name = String(snap.data()?.businessName || "");
                setStoreName(name);
                setSavedStoreName(name);
            })
            .catch((err) => console.error("Error loading store name:", err));
    }, [user?.uid]);

    const handleSaveStoreName = async () => {
        if (!user?.uid) return;
        const problem = storeNameError(storeName);
        if (problem) {
            toast.error(problem);
            return;
        }
        setSavingStoreName(true);
        try {
            await saveStoreName(user.uid, storeName);
            setSavedStoreName(storeName.trim());
            toast.success("Store name saved and updated on your listings");
        } catch (err) {
            console.error("Error saving store name:", err);
            toast.error("Failed to save store name");
        } finally {
            setSavingStoreName(false);
        }
    };
    const [photoPreviewURL, setPhotoPreviewURL] = useState<string | null>(null);

    useEffect(() => {
        if (!user?.uid) return;
        const fetchLocation = async () => {
            try {
                const snap = await getDoc(doc(db, "users", user.uid));
                if (snap.exists()) {
                    const data = snap.data();
                    if (data?.location?.latitude && data?.location?.longitude) {
                        setCurrentCoords({
                            lat: data.location.latitude,
                            lng: data.location.longitude,
                        });
                        if (data.address) {
                            setCurrentAddress(data.address);
                        } else {
                            try {
                                const addr = await reverseGeocode(data.location.latitude, data.location.longitude);
                                setCurrentAddress(addr.formattedAddress);
                            } catch {
                                setCurrentAddress(`${data.location.latitude.toFixed(4)}, ${data.location.longitude.toFixed(4)}`);
                            }
                        }
                    }
                }
            } catch (err) {
                console.error("Error fetching provider location:", err);
            }
        };
        fetchLocation();
    }, [user?.uid]);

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
            await uploadBytes(photoRef, profilePhotoFile);
            const photoURL = await getDownloadURL(photoRef);

            await updateProfile(auth.currentUser, {
                photoURL,
            });

            await setDoc(
                doc(db, "users", user.uid),
                {
                    photoURL,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );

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

            await updateProfile(auth.currentUser, {
                photoURL: null,
            });

            await setDoc(
                doc(db, "users", user.uid),
                {
                    photoURL: null,
                    updatedAt: new Date().toISOString(),
                },
                { merge: true }
            );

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

            setCurrentCoords({ lat, lng });
            setCurrentAddress(formattedAddress);
            toast.success("Location updated successfully!");
        } catch (error: GeolocationPositionError | FirebaseError | unknown) {
            console.error("Error updating location:", error);
            const errMsg = error instanceof FirebaseError ? error.message : error instanceof GeolocationPositionError ? error.message : "Failed to acquire location. Please ensure location permissions are enabled.";
            toast.error(errMsg || "Failed to acquire location. Please ensure location permissions are enabled.");
        } finally {
            setUpdatingLocation(false);
        }
    };

    const specializations = [
        { id: 1, name: "Tailoring", type: "Services", url: "www.youtube.com", status: "verified", date: "wed 01 Aug 2024, 12:00" },
        { id: 2, name: "Web Development", type: "Field Expert", url: "www.youtube.com", status: "pending", date: "wed 01 Aug 2024, 12:00" },
        { id: 3, name: "Barbing", type: "Services", url: "www.youtube.com", status: "rejected", date: "wed 01 Aug 2024, 12:00" },
        { id: 4, name: "Mobile Development", type: "Field Expert", url: "www.youtube.com", status: "rejected", date: "wed 01 Aug 2024, 12:00" },
        { id: 5, name: "Hair Styling", type: "Services", url: "www.youtube.com", status: "verified", date: "wed 01 Aug 2024, 12:00" },
    ];

    const filteredSpecializations = statusFilter === "all"
        ? specializations
        : specializations.filter(spec => spec.status === statusFilter);

    const handleTryAgain = (type: string) => {
        if (type === "Field Expert") {
            navigate("/field-experts");
        } else if (type === "Services") {
            navigate("/service-provider");
        }
    };

    return(
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-12 overflow-x-hidden">
            <Header Title={'Settings'} />
            <Tabs defaultValue="profile" className="" >
                <TabsList className={'overflow-scroll scrollbar-hide text-xs md:text-base pl-60 lg:pl-0'}>
                    <TabsTrigger value="profile">Profile Information</TabsTrigger>
                    <TabsTrigger value="specialization">My Specialization</TabsTrigger>
                    <TabsTrigger value="banks">Banks</TabsTrigger>
                    <TabsTrigger value="Refer">Refer & Earn</TabsTrigger>
                    <TabsTrigger value="Account">Account Settings</TabsTrigger>

                </TabsList>
                <TabsContent value="profile"  >
                    <div className={'flex flex-col gap-4 lg:w-[35%] py-4'}>
                        {/* Profile Photo Section */}
                        <div className={'space-y-3'}>
                            <div className={'flex items-center gap-3'}>
                                <div className={'overflow-hidden rounded-xl w-20 h-20 bg-gray-100 border-2 border-amber-200 flex items-center justify-center'}>
                                    {user?.photoURL ? (
                                        <img src={user.photoURL} alt="Profile" className="w-full h-full object-cover"/>
                                    ) : (
                                        <ImageIcon className="w-8 h-8 text-gray-400" />
                                    )}
                                </div>
                                <div className={'flex flex-col gap-2 flex-1'}>
                                    <p className={'text-xs font-semibold text-gray-700'}>Profile Photo</p>
                                    <p className={'text-[11px] text-gray-500'}>Users see this when deciding to hire you - builds trust & increases bookings</p>
                                    <div className="flex gap-2">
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
                                        {user?.photoURL && (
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

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>Store Name</Label>
                            <p className={'text-[11px] text-gray-500 pb-2'}>Buyers see this on your marketplace listings.</p>
                            <div className="flex gap-2">
                                <Input
                                    value={storeName}
                                    maxLength={STORE_NAME_MAX}
                                    onChange={(e) => setStoreName(e.target.value)}
                                    placeholder={"e.g. Ada's Beauty Supplies"}
                                />
                                <Button
                                    type="button"
                                    onClick={handleSaveStoreName}
                                    disabled={savingStoreName || storeName.trim() === savedStoreName}
                                    className="shrink-0 bg-primary text-black hover:bg-primary/90"
                                >
                                    {savingStoreName ? <MiniSpinner size="xs" /> : "Save"}
                                </Button>
                            </div>
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>First Name</Label>
                            <Input placeholder={'Input First Name..'} />
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>Last Name</Label>
                            <Input placeholder={'Input Last Name..'} />
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>Email</Label>
                            <Input placeholder={'Input Email..'} />
                        </div>

                        <div className={' '}>
                            <Label className={'py-3 mt-3'}>Phone Number</Label>
                            <Input placeholder={'Input Phone Number..'} />
                        </div>
                    </div>
                </TabsContent>
                <TabsContent value="specialization" >
                    <div className={'w-full '}>

                        <div className={'flex items-center justify-between w-full mb-4 mt-4'}>
                            <p>{statusFilter.toUpperCase()}</p>

                            <div>
                                <Select value={statusFilter} onValueChange={setStatusFilter}>
                                    <SelectTrigger className="w-[200px]">
                                        <SelectValue placeholder="---Select Status---"  />
                                    </SelectTrigger>

                                    <SelectContent>
                                        <SelectGroup>
                                            <SelectItem value="all">All</SelectItem>
                                            <SelectItem value="pending">Pending</SelectItem>
                                            <SelectItem value="verified">Verified</SelectItem>
                                            <SelectItem value="rejected">Rejected</SelectItem>
                                        </SelectGroup>

                                    </SelectContent>
                                </Select>
                            </div>
                        </div>

                        <div className={'grid lg:grid-cols-3 gap-4 md:grid-cols-2 grid-cols-1'}>
                            {filteredSpecializations.map((spec) => (
                                <Card key={spec.id} className={'p-4'}>
                                    <CardContent className={'flex items-center justify-between '}>
                                        <div className={'flex flex-col justify-between text-sm items-start gap-4'}>
                                            <div className={'flex flex-col gap-1 items-start'}>
                                                <p>Service Name</p>
                                                <p className={'text-xs'}>{spec.type}</p>
                                            </div>
                                            <div className={'flex flex-col justify-between text-sm items-start'}>
                                                <p>Uploaded URL</p>
                                                <p className={'text-xs'}>{spec.url}</p>
                                            </div>
                                        </div>

                                        <div className={'flex items-end flex-col gap-2'}>
                                            <StatusBadge status={spec.status} />
                                            <p className={'text-xs'}>{spec.date}</p>
                                            {spec.status === "rejected" && (
                                                <Button
                                                    size="sm"
                                                    className="mt-2"
                                                    onClick={() => handleTryAgain(spec.type)}
                                                >
                                                    Try Again
                                                </Button>
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>
                            ))}
                        </div>
                    </div>
                </TabsContent>
                <TabsContent value="banks">
                    <div className={'flex justify-end py-4'}>
                        <Sheet>
                            <SheetTrigger asChild>
                                <Button>Add New</Button>
                            </SheetTrigger>
                            <SheetContent className={'overflow-scroll scrollbar-hide'}>
                                <SheetHeader>
                                    <SheetTitle className="text-xl font-semibold">Add Bank</SheetTitle>
                                </SheetHeader>

                                <div className="py-2 px-4 w-full flex flex-col gap-8">
                                    <div className={'w-full'}>
                                        <Label className={'mb-4 text-xs'}>Account Name</Label>
                                        <Input placeholder="Enter Account Name"
                                                />
                                    </div>

                                    <div className={'w-full'}>
                                        <Label className={'mb-4 text-xs'}>Bank Name</Label>

                                        <Select value={statusFilter} onValueChange={setStatusFilter} >
                                            <SelectTrigger className="w-full">
                                                <SelectValue placeholder="---Select Bank---"  />
                                            </SelectTrigger>

                                            <SelectContent >
                                                <SelectGroup>
                                                    <SelectItem value="all">Opay</SelectItem>
                                                    <SelectItem value="pending">Access Bank</SelectItem>
                                                    <SelectItem value="verified">First Bank</SelectItem>
                                                    <SelectItem value="rejected">Sterling Bank</SelectItem>
                                                </SelectGroup>

                                            </SelectContent>
                                        </Select>
                                    </div>


                                    <div className={'w-full'}>
                                        <Label className={'mb-4 text-xs'}>Account Number</Label>
                                        <Input placeholder="Enter Account Number"
                                        />
                                    </div>
                                </div>

                                <SheetFooter className="flex flex-col space-y-2">
                                    <Button className="w-full bg-blue-600 hover:bg-blue-700">
                                        Add Bank
                                    </Button>
                                    <SheetClose asChild>
                                        <Button variant="outline" className="w-full">
                                            Close
                                        </Button>
                                    </SheetClose>
                                </SheetFooter>
                            </SheetContent>
                        </Sheet>
                    </div>
                    <div className={'flex flex-col gap-3 w-full py-4'}>
                        <div className={'flex items-center justify-between text-sm bg-[#FFFEF9] p-4 shadow shadow-sm rounded-lg'}>
                            <p>Account Name</p>
                            <p>Bank Name</p>
                            <p>09030213142</p>

                        </div>


                        <div className={'flex items-center justify-between text-sm bg-[#FFFEF9] p-4 shadow shadow-sm rounded-lg'}>
                            <p>Account Name</p>
                            <p>Bank Name</p>
                            <p>09030213142</p>

                        </div>
                    </div>

                </TabsContent>

                <TabsContent value="Refer">
                    <div className={'flex items-start justify-between w-full py-4 flex-col md:flex-row gap-10'}>
<div className={'flex-2 '}>
    <img src={'https://placehold.co/454x343'} alt={'image'}/>
    <p className={' text-start mt-4 text-sm lg:w-[60%]'}>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Aliquam eu posuere lorem. Donec pulvinar orci at enim tincidunt convallis. Etiam consequat justo eu ultrices molestie.  </p>
</div>

                        <div className={'flex-1'}>
                            <p className={'text-lg text-start'}>Your Referral code</p>

                            <div className={'flex items-center gap-3 mt-4'}>
                                <div className={'border rounded-lg flex items-center justify-center py-2 px-20'}>
<p>12GBSU</p>
                                </div>
                            <FaPaste/>
                            </div>
                            <Button className={'flex items-center bg-[#FFDB58] gap-3 mt-20 px-26'}>
                                <p>Share Referral Code</p>
                            </Button>


                        </div>
                    </div>

                </TabsContent>

                <TabsContent value="Account">
                    <div className={'flex flex-col gap-3 lg:w-[45%] py-4 items-start pb-20'}>
                        <div className={'flex flex-col gap-2 items-start w-full'}>
                            <p className="font-bold text-gray-900 text-sm">Location Details</p>
                            <p className={'text-xs text-gray-500 text-start'}>
                                We use your GPS location to match you with nearby service requests and orders. Keep your location updated to receive booking requests near you.
                            </p>
                            {currentAddress && (
                                <div className="mt-2 p-3 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-gray-700 w-full">
                                    <span className="font-semibold text-gray-900 block mb-0.5">Current Saved Location:</span>
                                    <p className="text-gray-600 line-clamp-2">{currentAddress}</p>
                                    {currentCoords && (
                                        <p className="text-[10px] text-gray-400 mt-1">
                                            Coords: {currentCoords.lat.toFixed(5)}, {currentCoords.lng.toFixed(5)}
                                        </p>
                                    )}
                                </div>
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

                        <p className={'mt-4'}>Change Password</p>

                        <div className={'w-full'}>
                            <Label className={'mb-4 text-xs'}>Current Password</Label>
                            <Input placeholder="******"
                                   rightIcon={<FaEyeSlash />}
                                   type={'password'} />
                        </div>

                        <div className={'w-full'}>
                            <Label className={'mb-4 text-xs'}>New Password</Label>
                            <Input placeholder="******"
                                   rightIcon={<FaEyeSlash />}
                                   type={'password'} />
                        </div>

                        <div className={'w-full'}>
                            <Label className={'mb-4 text-xs'}>Confirm Password</Label>
                            <Input placeholder="******"
                                   rightIcon={<FaEyeSlash />}
                                   type={'password'} />
                        </div>




                        <AlertDialog>
                            <AlertDialogTrigger asChild>
                                <Button className={' w-full bg-red-400  mt-8'}>
                                    <p>Delete Account</p>
                                </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                                <AlertDialogHeader>
                                    <AlertDialogTitle>Are you absolutely sure?</AlertDialogTitle>
                                    <AlertDialogDescription>
                                        This action cannot be undone. This will permanently delete your
                                        account and remove your data from our servers.
                                    </AlertDialogDescription>

                                    <div>

                                            <Label className={'mb-4 text-xs'}>What's your reason ?.</Label>
                                            <RadioGroup defaultValue=" "  className={'flex flex-col gap-3'}>
                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Male" id="Male" />
                                                    <Label >Reason 1</Label>
                                                </div>
                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Female" id="Female" />
                                                    <Label >Reason 2</Label>
                                                </div>

                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Femalee" id="Femalee" />
                                                    <Label >Reason 3</Label>

                                                </div>

                                                <div className="flex items-center space-x-2">
                                                    <RadioGroupItem value="Females" id="Females" />
                                                    <Label >Reason 4</Label>
                                                </div>
                                            </RadioGroup>

                                    </div>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                                    <AlertDialogAction>Proceed</AlertDialogAction>
                                </AlertDialogFooter>
                            </AlertDialogContent>
                        </AlertDialog>

                    </div>

                </TabsContent>
            </Tabs>
        </div>
    )
}

export default SettingsPage;