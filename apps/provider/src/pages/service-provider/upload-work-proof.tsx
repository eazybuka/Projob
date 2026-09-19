import { useState, useEffect } from 'react';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb";
import { Header } from "@/components/ui/header";
import { FaVideo, FaTrash } from 'react-icons/fa6';
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { collection, addDoc, doc, getDoc, setDoc, updateDoc, getDocs } from 'firebase/firestore';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { db, storage } from '@/config/firebase';
import { useAuth } from '@/context/auth-context';
import { toast } from "sonner";
import { performOCR } from "@/lib/utils.ts";
import { Loader2 } from 'lucide-react';

// Define types
interface SubService {
    id: string;
    name: string;
    description?: string;
    price: number | null;
    currency: string;
    duration: string | null;
    addOn?: boolean;
}

interface Subcategory {
    id: string;
    name: string;
    description: string;
    subServices: SubService[];
}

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
    { value: "nin", label: "National Identity Number (NIN)" },
    { value: "drivers_license", label: "Driver's License" },
    { value: "voters_card", label: "Permanent Voter's Card (PVC)" },
    { value: "international_passport", label: "International Passport" },
];

function UploadWorkProofPage() {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const { user } = useAuth();

    // Services state
    const [services, setServices] = useState<Service[]>([]);
    const [loadingServices, setLoadingServices] = useState(true);

    // State
    const [videoUrl, setVideoUrl] = useState('');
    const [selectedIdType, setSelectedIdType] = useState('');
    const [isSubmitting, setIsSubmitting] = useState(false);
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
        type: null
    });
    const [passport, setPassport] = useState<DocumentUpload>({
        file: null,
        preview: null,
        url: null,
        type: null
    });
    const [utilityBill, setUtilityBill] = useState<DocumentUpload>({
        file: null,
        preview: null,
        url: null,
        type: null
    });

    const [selectedServiceData, setSelectedServiceData] = useState<{
        service: Service | null;
        subcategories: Subcategory[];
        subServices: SubService[];
    }>({
        service: null,
        subcategories: [],
        subServices: []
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
            toast.error('Failed to load services');
        } finally {
            setLoadingServices(false);
        }
    };

    // Get selected data from URL params - wait for services to load
    useEffect(() => {
        if (loadingServices || services.length === 0) return; // Wait for services to load

        const serviceId = searchParams.get('service');
        const subcategoryIds = searchParams.get('subcategories')?.split(',') || [];
        const subServiceIds = searchParams.get('subservices')?.split(',') || [];

        if (!serviceId) {
            toast.error('No service selected. Redirecting...');
            navigate('/service-provider/service-verification/select-services');
            return;
        }

        const service = services.find(s => s.id === serviceId);

        if (!service) {
            toast.error('Invalid service. Redirecting...');
            navigate('/service-provider/service-verification/select-services');
            return;
        }

        const subcategories = service.subcategories.filter(sub =>
            subcategoryIds.includes(sub.id)
        );

        const subServices = subcategories.flatMap(sub =>
            sub.subServices.filter(ss => subServiceIds.includes(ss.id))
        );

        setSelectedServiceData({
            service,
            subcategories,
            subServices
        });

        fetchUserData();
    }, [searchParams, navigate, services, loadingServices]);

    // Fetch user data from Firestore
    const fetchUserData = async () => {
        try {
            if (!user) {
                toast.error('Please log in to continue');
                navigate('/login');
                return;
            }

            const userDoc = await getDoc(doc(db, 'users', user.uid));
            if (userDoc.exists()) {
                const data = userDoc.data();
                setUserData({
                    userId: user.uid,
                    name: data.name || data.displayName || '',
                    phoneNumber: data.phoneNumber || data.phone || ''
                });
            } else {
                setUserData({
                    userId: user.uid,
                    name: user.displayName || user.email || '',
                    phoneNumber: user.phoneNumber || ''
                });
            }
        } catch (error) {
            console.error('Error fetching user data:', error);
            if (user) {
                setUserData({
                    userId: user.uid,
                    name: user.displayName || user.email || '',
                    phoneNumber: user.phoneNumber || ''
                });
            }
        }
    };

    // Handle file selection and preview
    const handleFileChange = async (
        e: React.ChangeEvent<HTMLInputElement>,
        setDocument: React.Dispatch<React.SetStateAction<DocumentUpload>>,
        documentType: 'govId' | 'passport' | 'utility'
    ) => {
        const file = e.target.files?.[0];
        if (!file) return;

        // Validate file size (5MB max)
        if (file.size > 5 * 1024 * 1024) {
            toast.error('File size should not exceed 5MB');
            return;
        }

        // Validate file type
        const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'application/pdf'];
        if (!validTypes.includes(file.type)) {
            toast.error('Please upload a valid image (JPG, PNG) or PDF file');
            return;
        }

        // Create preview for images
        if (file.type.startsWith('image/')) {
            const reader = new FileReader();
            reader.onloadend = () => {
                setDocument({
                    file,
                    preview: reader.result as string,
                    url: null,
                    type: null
                });
            };
            reader.readAsDataURL(file);

            // Perform OCR for government ID
            if (documentType === 'govId' && file.type.startsWith('image/')) {
                await performOCR(file, setGovIdExpiryDate, setIsExtractingDate, toast);
            }

        } else {
            setDocument({
                file,
                preview: null,
                url: null,
                type: null
            });
            toast.info('PDF uploaded. Please enter expiry date manually.');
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
            type: null
        });

        // Clear expiry date when removing file
        if (documentType === 'govId') {
            setGovIdExpiryDate('');
            // Reset the input element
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
    const uploadFileToStorage = async (
        file: File,
        path: string
    ): Promise<string> => {
        try {
            const storageRef = ref(storage, path);

            const metadata = {
                contentType: file.type,
                customMetadata: {
                    uploadedBy: userData?.userId || 'unknown'
                }
            };

            const snapshot = await uploadBytes(storageRef, file, metadata);
            const downloadURL = await getDownloadURL(snapshot.ref);
            return downloadURL;
        } catch (error) {
            console.error('Upload error:', error);
            throw error;
        }
    };

    // Organize verification data structure
    const prepareVerificationData = (): VerificationData => {
        if (!selectedServiceData.service) {
            throw new Error('No service selected');
        }

        const subcategoriesWithServices = selectedServiceData.subcategories.map(subcategory => {
            const subServicesForCategory = subcategory.subServices.filter(ss =>
                selectedServiceData.subServices.some(selected => selected.id === ss.id)
            );

            return {
                id: subcategory.id,
                name: subcategory.name,
                subServices: subServicesForCategory.map(ss => ({
                    id: ss.id,
                    name: ss.name
                }))
            };
        }).filter(sub => sub.subServices.length > 0);

        return {
            service: {
                id: selectedServiceData.service.id,
                name: selectedServiceData.service.serviceName
            },
            subcategories: subcategoriesWithServices
        };
    };

    // Validate expiry dates
    const validateExpiryDates = (): boolean => {
        const today = new Date();
        today.setHours(0, 0, 0, 0);

        if (govIdExpiryDate) {
            const expiryDate = new Date(govIdExpiryDate);
            if (expiryDate <= today) {
                toast.error('Government ID has expired. Please use a valid document.');
                return false;
            }
        }

        return true;
    };

    // Validate all required fields
    const validateForm = (): boolean => {
        if (!videoUrl || !videoUrl.trim()) {
            toast.error('Please enter a video URL');
            return false;
        }

        if (!videoUrl.includes('youtube.com') && !videoUrl.includes('youtu.be')) {
            toast.error('Please enter a valid YouTube URL');
            return false;
        }

        if (!selectedIdType) {
            toast.error('Please select a government ID type');
            return false;
        }

        if (!governmentId.file) {
            toast.error('Please upload your government ID');
            return false;
        }

        if (!govIdExpiryDate) {
            toast.error('Please enter government ID expiry date');
            return false;
        }

        if (!passport.file) {
            toast.error('Please upload your passport photograph');
            return false;
        }

        if (!utilityBill.file) {
            toast.error('Please upload a utility bill');
            return false;
        }

        if (!utilityBillDate) {
            toast.error('Please enter utility bill date');
            return false;
        }

        return validateExpiryDates();
    };

    // Handle continue - submit all data
    const handleContinue = async () => {
        if (!validateForm()) return;

        if (!userData) {
            toast.error('User data not loaded. Please refresh the page.');
            return;
        }

        setIsSubmitting(true);

        try {
            const verificationData = prepareVerificationData();
            const timestamp = Date.now();

            // Upload all documents to Firebase Storage
            toast.info('Uploading documents...');

            const [govIdUrl, passportUrl, utilityBillUrl] = await Promise.all([
                governmentId.file ? uploadFileToStorage(
                    governmentId.file,
                    `verification/${userData.userId}/government_id_${timestamp}`
                ) : Promise.resolve(''),
                passport.file ? uploadFileToStorage(
                    passport.file,
                    `verification/${userData.userId}/passport_${timestamp}`
                ) : Promise.resolve(''),
                utilityBill.file ? uploadFileToStorage(
                    utilityBill.file,
                    `verification/${userData.userId}/utility_bill_${timestamp}`
                ) : Promise.resolve('')
            ]);

            toast.info('Submitting verification request...');

            // Add to verification collection
            await addDoc(collection(db, 'verification'), {
                userId: userData.userId,
                userName: userData.name,
                phoneNumber: userData.phoneNumber,
                service: verificationData.service,
                subcategories: verificationData.subcategories,
                videoUrl: videoUrl.trim(),
                documents: {
                    governmentId: {
                        type: selectedIdType,
                        url: govIdUrl,
                        expiryDate: govIdExpiryDate,
                        status: 'pending'
                    },
                    passport: {
                        url: passportUrl,
                        expiryDate: passportExpiryDate || null,
                        status: 'pending',
                        type: 'passport'
                    },
                    utilityBill: {
                        url: utilityBillUrl,
                        issueDate: utilityBillDate,
                        status: 'pending',
                        type: 'utilityBill'
                    }
                },
                status: 'pending',
                videoStatus: 'pending',
                submittedAt: new Date(),
                createdAt: new Date()
            });

            // Update provider's services document
            const servicesDocRef = doc(db, 'services', userData.userId);
            const servicesDoc = await getDoc(servicesDocRef);

            if (servicesDoc.exists()) {
                await updateDoc(servicesDocRef, {
                    verifying: true,
                    updatedAt: new Date()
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
                    updatedAt: new Date()
                });
            }

            toast.success('Service verification request submitted successfully!');
            navigate('/service-provider');
        } catch (error) {
            console.error('Error submitting verification:', error);
            toast.error('Failed to submit verification request. Please try again.');
        } finally {
            setIsSubmitting(false);
        }
    };

    // Loading state
    if (loadingServices) {
        return (
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#E6C34F]" />
                <p className="ml-3 text-gray-600">Loading services...</p>
            </div>
        );
    }

    return (
        <div className="py-4 pb-12 px-2.5 sm:px-4 md:px-6">
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/service-provider/service-verification/select-services">
                                Service Verification
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/service-provider/service-verification/select-services">
                                Select Service
                            </BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Upload Work Proof</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Upload Work Proof & Documents'} />

            <div className={'flex lg:flex-row justify-between items-start w-full flex-col gap-3'}>
                <div className={'flex-2'}>
                    <p className={'text-start'}>
                        Upload a single YouTube video showcasing your work and provide verification documents. All submissions will be reviewed by our admin team.
                    </p>
                </div>

                <div className={'flex flex-row flex-1 items-center justify-start gap-3'}>
                    <Link to={'/'} className={'text-[#E6C34F]'}>Watch Sample</Link>
                    <FaVideo />
                </div>
            </div>

            {/* Important Notice */}
            <div className={'py-4'}>
                <Alert className={'border-[#E6C34F] bg-[#E6C34F]/10'}>
                    <AlertDescription className={'text-start'}>
                        <strong>Important:</strong> Please upload a compilation video demonstrating your work and provide all required documents for verification. Expiry dates will be automatically extracted from images when possible.
                    </AlertDescription>
                </Alert>
            </div>

            {/* Display selected services breakdown */}
            {selectedServiceData.service && (
                <div className={'py-4'}>
                    <h2 className={'text-xl font-semibold text-start mb-4'}>
                        Selected Services Summary
                    </h2>

                    <Card className={'mb-4'}>
                        <CardContent className={'pt-6'}>
                            <h3 className={'text-lg font-semibold text-start mb-3'}>
                                {selectedServiceData.service.serviceName}
                            </h3>

                            {selectedServiceData.subcategories.map((subcategory) => {
                                const subServicesForCategory = subcategory.subServices.filter(ss =>
                                    selectedServiceData.subServices.some(selected => selected.id === ss.id)
                                );

                                if (subServicesForCategory.length === 0) return null;

                                return (
                                    <div key={subcategory.id} className={'mb-4 pl-4 border-l-2 border-[#E6C34F]'}>
                                        <h4 className={'font-semibold text-start mb-2'}>
                                            {subcategory.name}
                                        </h4>
                                        <ul className={'list-disc list-inside text-start space-y-1'}>
                                            {subServicesForCategory.map((subService) => (
                                                <li key={subService.id} className={'text-gray-700'}>
                                                    {subService.name}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                );
                            })}
                        </CardContent>
                    </Card>
                </div>
            )}

            {/* Work Proof Video */}
            <div className={'py-6'}>
                <Card className={'lg:max-w-[60%]'}>
                    <CardContent className={'flex flex-col gap-4 pt-6'}>
                        <div>
                            <h1 className={'text-lg text-start font-semibold mb-2'}>
                                Work Proof Video
                            </h1>
                            <p className={'text-sm text-start text-gray-600'}>
                                Provide a YouTube link showcasing your work for all selected services.
                            </p>
                        </div>

                        <div className={'w-full'}>
                            <Input
                                placeholder={'Enter YouTube Video URL (e.g., https://www.youtube.com/watch?v=...)'}
                                value={videoUrl}
                                onChange={(e) => setVideoUrl(e.target.value)}
                                disabled={isSubmitting}
                            />
                        </div>

                        <div className={'text-start text-sm text-gray-500'}>
                            <p className={'font-medium mb-1'}>Accepted formats:</p>
                            <ul className={'list-disc list-inside ml-2 space-y-1'}>
                                <li>https://www.youtube.com/watch?v=XXXXXXXXXXX</li>
                                <li>https://youtu.be/XXXXXXXXXXX</li>
                            </ul>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Government ID Upload */}
            <div className={'py-6'}>
                <Card className={'lg:max-w-[60%]'}>
                    <CardContent className={'flex flex-col gap-4 pt-6'}>
                        <div>
                            <h1 className={'text-lg text-start font-semibold mb-2'}>
                                Government Issued ID
                            </h1>
                            <p className={'text-sm text-start text-gray-600'}>
                                Select your ID type and upload a clear copy. Expiry date will be extracted automatically.
                            </p>
                        </div>

                        <div className={'w-full space-y-4'}>
                            <div>
                                <Label htmlFor="id-type" className={'text-start block mb-2'}>
                                    ID Type *
                                </Label>
                                <Select
                                    value={selectedIdType}
                                    onValueChange={setSelectedIdType}
                                    disabled={isSubmitting}
                                >
                                    <SelectTrigger id="id-type" className="w-full">
                                        <SelectValue placeholder="Select ID type" />
                                    </SelectTrigger>
                                    <SelectContent>
                                        {NIGERIAN_ID_TYPES.map((idType) => (
                                            <SelectItem key={idType.value} value={idType.value}>
                                                {idType.label}
                                            </SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            </div>

                            <div>
                                <Label htmlFor="gov-id" className={'text-start block mb-2'}>
                                    Upload ID Document *
                                </Label>
                                <Input
                                    id="gov-id"
                                    type="file"
                                    accept="image/jpeg,image/jpg,image/png,application/pdf"
                                    onChange={(e) => handleFileChange(e, setGovernmentId, 'govId')}
                                    disabled={isSubmitting || isExtractingDate}
                                    className={'cursor-pointer'}
                                />
                                <p className={'text-xs text-gray-500 mt-1'}>
                                    Max file size: 5MB. Accepted formats: JPG, PNG, PDF
                                </p>
                            </div>

                            {governmentId.preview && (
                                <div className={'relative w-full max-w-sm'}>
                                    <img
                                        src={governmentId.preview}
                                        alt="Government ID Preview"
                                        className={'w-full h-auto rounded-lg border'}
                                    />
                                    <Button
                                        type="button"
                                        variant="destructive"
                                        size="icon"
                                        className={'absolute top-2 right-2'}
                                        onClick={() => handleRemoveFile(setGovernmentId, 'govId')}
                                        disabled={isSubmitting}
                                    >
                                        <FaTrash className={'w-4 h-4'} />
                                    </Button>
                                </div>
                            )}
                            {governmentId.file && !governmentId.preview && (
                                <div className={'flex items-center justify-between p-3 bg-gray-100 rounded'}>
                                    <span className={'text-sm'}>{governmentId.file.name}</span>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleRemoveFile(setGovernmentId, 'govId')}
                                        disabled={isSubmitting}
                                    >
                                        <FaTrash className={'w-4 h-4'} />
                                    </Button>
                                </div>
                            )}

                            <div>
                                <Label htmlFor="gov-id-expiry" className={'text-start block mb-2'}>
                                    Expiry Date * {isExtractingDate && '(Extracting...)'}
                                </Label>
                                <Input
                                    id="gov-id-expiry"
                                    type="date"
                                    value={govIdExpiryDate}
                                    onChange={(e) => setGovIdExpiryDate(e.target.value)}
                                    disabled={isSubmitting || isExtractingDate}
                                    min={new Date().toISOString().split('T')[0]}
                                />
                                <p className={'text-xs text-gray-500 mt-1'}>
                                    {govIdExpiryDate ?
                                        `Document expires on ${new Date(govIdExpiryDate).toLocaleDateString()}` :
                                        'Auto-extracted or enter manually'
                                    }
                                </p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Passport Photograph Upload */}
            <div className={'py-6'}>
                <Card className={'lg:max-w-[60%]'}>
                    <CardContent className={'flex flex-col gap-4 pt-6'}>
                        <div>
                            <h1 className={'text-lg text-start font-semibold mb-2'}>
                                Passport Photograph
                            </h1>
                            <p className={'text-sm text-start text-gray-600'}>
                                Upload a recent passport-sized photograph with a clear background.
                            </p>
                        </div>

                        <div className={'w-full space-y-4'}>
                            <div>
                                <Label htmlFor="passport" className={'text-start block mb-2'}>
                                    Upload Passport Photo *
                                </Label>
                                <Input
                                    id="passport"
                                    type="file"
                                    accept="image/jpeg,image/jpg,image/png"
                                    onChange={(e) => handleFileChange(e, setPassport, 'passport')}
                                    disabled={isSubmitting || isExtractingDate}
                                    className={'cursor-pointer'}
                                />
                                <p className={'text-xs text-gray-500 mt-1'}>
                                    Max file size: 5MB. Accepted formats: JPG, PNG
                                </p>
                            </div>

                            {passport.preview && (
                                <div className={'relative w-full max-w-xs'}>
                                    <img
                                        src={passport.preview}
                                        alt="Passport Preview"
                                        className={'w-full h-auto rounded-lg border'}
                                    />
                                    <Button
                                        type="button"
                                        variant="destructive"
                                        size="icon"
                                        className={'absolute top-2 right-2'}
                                        onClick={() => handleRemoveFile(setPassport, 'passport')}
                                        disabled={isSubmitting}
                                    >
                                        <FaTrash className={'w-4 h-4'} />
                                    </Button>
                                </div>
                            )}

                            {passportExpiryDate && (
                                <div>
                                    <Label htmlFor="passport-expiry" className={'text-start block mb-2'}>
                                        Passport Expiry Date (Optional)
                                    </Label>
                                    <Input
                                        id="passport-expiry"
                                        type="date"
                                        value={passportExpiryDate}
                                        onChange={(e) => setPassportExpiryDate(e.target.value)}
                                        disabled={isSubmitting}
                                    />
                                </div>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Utility Bill Upload */}
            <div className={'py-6'}>
                <Card className={'lg:max-w-[60%]'}>
                    <CardContent className={'flex flex-col gap-4 pt-6'}>
                        <div>
                            <h1 className={'text-lg text-start font-semibold mb-2'}>
                                Utility Bill
                            </h1>
                            <p className={'text-sm text-start text-gray-600'}>
                                Upload a recent utility bill (electricity, water, or gas) as proof of address.
                            </p>
                        </div>

                        <div className={'w-full space-y-4'}>
                            <div>
                                <Label htmlFor="utility-bill" className={'text-start block mb-2'}>
                                    Upload Utility Bill *
                                </Label>
                                <Input
                                    id="utility-bill"
                                    type="file"
                                    accept="image/jpeg,image/jpg,image/png,application/pdf"
                                    onChange={(e) => handleFileChange(e, setUtilityBill, 'utility')}
                                    disabled={isSubmitting}
                                    className={'cursor-pointer'}
                                />
                                <p className={'text-xs text-gray-500 mt-1'}>
                                    Max file size: 5MB. Accepted formats: JPG, PNG, PDF
                                </p>
                            </div>

                            {utilityBill.preview && (
                                <div className={'relative w-full max-w-sm'}>
                                    <img
                                        src={utilityBill.preview}
                                        alt="Utility Bill Preview"
                                        className={'w-full h-auto rounded-lg border'}
                                    />
                                    <Button
                                        type="button"
                                        variant="destructive"
                                        size="icon"
                                        className={'absolute top-2 right-2'}
                                        onClick={() => handleRemoveFile(setUtilityBill, 'utility')}
                                        disabled={isSubmitting}
                                    >
                                        <FaTrash className={'w-4 h-4'} />
                                    </Button>
                                </div>
                            )}
                            {utilityBill.file && !utilityBill.preview && (
                                <div className={'flex items-center justify-between p-3 bg-gray-100 rounded'}>
                                    <span className={'text-sm'}>{utilityBill.file.name}</span>
                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => handleRemoveFile(setUtilityBill, 'utility')}
                                        disabled={isSubmitting}
                                    >
                                        <FaTrash className={'w-4 h-4'} />
                                    </Button>
                                </div>
                            )}

                            <div>
                                <Label htmlFor="utility-date" className={'text-start block mb-2'}>
                                    Bill Issue Date *
                                </Label>
                                <Input
                                    id="utility-date"
                                    type="date"
                                    value={utilityBillDate}
                                    onChange={(e) => setUtilityBillDate(e.target.value)}
                                    disabled={isSubmitting}
                                    max={new Date().toISOString().split('T')[0]}
                                />
                                <p className={'text-xs text-gray-500 mt-1'}>
                                    Bill must be from the last 3 months
                                </p>
                            </div>
                        </div>
                    </CardContent>
                </Card>
            </div>

            {/* Submit button */}
            <div className={'flex justify-start lg:max-w-[30%] py-4 w-full'}>
                <Button
                    className={'bg-[#E6C34F] px-15 py-5 w-full'}
                    onClick={handleContinue}
                    disabled={isSubmitting || isExtractingDate}
                >
                    {isSubmitting ? 'Submitting...' : isExtractingDate ? 'Processing...' : 'Submit for Verification'}
                </Button>
            </div>
        </div>
    );
}

export default UploadWorkProofPage;