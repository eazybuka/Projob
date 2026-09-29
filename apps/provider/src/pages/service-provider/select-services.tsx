import { useState, useEffect, useMemo } from 'react';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { useNavigate } from "react-router-dom";
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { BrandLoader } from "@/components/auth/BrandLoader";
import { toast } from 'sonner';
import {
    Search,
    CheckCircle2,
    Briefcase,
    Wrench,
    Sparkles,
    ArrowRight,
    Check,
    HelpCircle,
    Layers,
    ListChecks,
    TrendingUp,
    ShieldCheck,
    X
} from "lucide-react";
import { VerificationStepper } from "@/components/verification/verification-stepper";
import type { SubService, Subcategory } from "../../../interfaces/interfaces";

interface CatalogService {
    id: string;
    serviceName: string;
    description: string;
    image?: string;
    subcategories: Subcategory[];
}

export default function SelectServicesPage() {
    const navigate = useNavigate();
    const [services, setServices] = useState<CatalogService[]>([]);
    const [loading, setLoading] = useState(true);
    const [searchQuery, setSearchQuery] = useState('');

    // State management
    const [selectedService, setSelectedService] = useState<string>('');
    const [selectedSubcategories, setSelectedSubcategories] = useState<string[]>([]);
    const [selectedSubServices, setSelectedSubServices] = useState<string[]>([]);

    // Fetch services from Firebase
    useEffect(() => {
        fetchServices();
    }, []);

    const fetchServices = async () => {
        try {
            const querySnapshot = await getDocs(collection(db, 'services-catalog'));
            const servicesData: CatalogService[] = [];

            querySnapshot.forEach((doc) => {
                servicesData.push({ id: doc.id, ...doc.data() } as CatalogService);
            });

            setServices(servicesData);
            if (servicesData.length > 0 && !selectedService) {
                // Auto-select first service for immediate high-engagement preview
                setSelectedService(servicesData[0].id);
            }
        } catch (error) {
            console.error('Error fetching services:', error);
            toast.error('Failed to load services catalog');
        } finally {
            setLoading(false);
        }
    };

    // Filter services based on search query
    const filteredServices = useMemo(() => {
        if (!searchQuery.trim()) return services;
        const q = searchQuery.toLowerCase();
        return services.filter(
            (s) =>
                s.serviceName.toLowerCase().includes(q) ||
                (s.description && s.description.toLowerCase().includes(q))
        );
    }, [services, searchQuery]);

    // Get current service object
    const currentService = useMemo(
        () => services.find((s) => s.id === selectedService),
        [services, selectedService]
    );

    // Get filtered subcategories based on selected service
    const filteredSubcategories: Subcategory[] = useMemo(
        () => currentService?.subcategories || [],
        [currentService]
    );

    // Handle service change
    const handleServiceChange = (serviceId: string) => {
        if (serviceId === selectedService) return;
        setSelectedService(serviceId);
        // Reset subcategories and subservices when service changes
        setSelectedSubcategories([]);
        setSelectedSubServices([]);
    };

    // Handle subcategory toggle (multiple allowed)
    const handleSubcategoryClick = (subcategoryId: string) => {
        setSelectedSubcategories((prev) => {
            if (prev.includes(subcategoryId)) {
                // Remove related subservices when unchecking
                const subcategory = filteredSubcategories.find((s) => s.id === subcategoryId);
                const subServiceIds = subcategory?.subServices?.map((ss) => ss.id) || [];
                setSelectedSubServices((prevSS) =>
                    prevSS.filter((id) => !subServiceIds.includes(id))
                );
                return prev.filter((id) => id !== subcategoryId);
            } else {
                // When selecting a subcategory, auto-select its subservices for quick setup
                const subcategory = filteredSubcategories.find((s) => s.id === subcategoryId);
                const newSubServiceIds = subcategory?.subServices?.map((ss) => ss.id) || [];
                setSelectedSubServices((prevSS) => Array.from(new Set([...prevSS, ...newSubServiceIds])));
                return [...prev, subcategoryId];
            }
        });
    };

    // Toggle all subcategories at once
    const handleSelectAllSubcategories = () => {
        if (selectedSubcategories.length === filteredSubcategories.length) {
            // Deselect all
            setSelectedSubcategories([]);
            setSelectedSubServices([]);
        } else {
            // Select all
            const allSubIds = filteredSubcategories.map((s) => s.id);
            const allSubServiceIds = filteredSubcategories.flatMap(
                (s) => s.subServices?.map((ss) => ss.id) || []
            );
            setSelectedSubcategories(allSubIds);
            setSelectedSubServices(allSubServiceIds);
        }
    };

    // Handle individual subservice toggle
    const handleSubServiceClick = (subServiceId: string) => {
        setSelectedSubServices((prev) => {
            if (prev.includes(subServiceId)) {
                return prev.filter((id) => id !== subServiceId);
            } else {
                return [...prev, subServiceId];
            }
        });
    };

    // Toggle all subservices for a specific subcategory
    const handleToggleAllForSubcategory = (subcategory: Subcategory) => {
        const subServiceIds = subcategory.subServices?.map((ss) => ss.id) || [];
        const allSelected = subServiceIds.every((id) => selectedSubServices.includes(id));

        if (allSelected) {
            setSelectedSubServices((prev) => prev.filter((id) => !subServiceIds.includes(id)));
        } else {
            setSelectedSubServices((prev) => Array.from(new Set([...prev, ...subServiceIds])));
        }
    };

    // Navigate to next page with selected data
    const handleContinue = () => {
        if (!selectedService) {
            toast.error('Please select a primary service category.');
            return;
        }
        if (selectedSubcategories.length === 0) {
            toast.error('Please select at least one specialization category.');
            return;
        }
        if (selectedSubServices.length === 0) {
            toast.error('Please select at least one specific offering or sub-service.');
            return;
        }

        const params = new URLSearchParams();
        params.append('service', selectedService);
        params.append('subcategories', selectedSubcategories.join(','));
        params.append('subservices', selectedSubServices.join(','));

        navigate(`/service-provider/service-verification/upload-work-proof?${params.toString()}`);
    };

    const isReadyToContinue =
        Boolean(selectedService) &&
        selectedSubcategories.length > 0 &&
        selectedSubServices.length > 0;

    // Loading state
    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[70vh] gap-4">
                <BrandLoader size="lg" message="Loading Service Catalog..." />
                <p className="text-xs text-gray-400">Fetching verified trade categories and specializations</p>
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
                            <BreadcrumbPage className="font-semibold text-gray-900">
                                Service Verification
                            </BreadcrumbPage>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage className="text-amber-800 font-bold bg-amber-100/70 px-2.5 py-0.5 rounded-md">
                                Step 1: Select Trades
                            </BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            {/* Stepper Header */}
            <VerificationStepper
                currentStep={1}
                title="Select Your Trade & Specializations"
                subtitle="Choose your primary trade and specify your exact services. Verified skills appear directly on customer search, smart recommendations, and your public profile."
            />

            {/* Main Content Layout */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
                {/* Left Column: Form Content */}
                <div className="lg:col-span-8 space-y-8">
                    {/* SECTION 1: PRIMARY SERVICE SELECTION */}
                    <div className="bg-white rounded-2xl p-5 sm:p-7 border border-gray-200/90 shadow-xs">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                            <div className="text-start">
                                <div className="flex items-center gap-2">
                                    <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-900 text-xs font-bold flex items-center justify-center">
                                        1
                                    </span>
                                    <h2 className="text-lg font-bold text-gray-900">
                                        Choose Primary Trade Category
                                    </h2>
                                </div>
                                <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                    Select the main service discipline you offer to clients.
                                </p>
                            </div>

                            {/* Search filter input */}
                            <div className="relative w-full sm:w-64">
                                <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                                <Input
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    placeholder="Filter categories..."
                                    className="pl-9 pr-8 text-xs h-9 bg-gray-50/70 border-gray-200 rounded-xl focus:bg-white"
                                />
                                {searchQuery && (
                                    <button
                                        onClick={() => setSearchQuery('')}
                                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                                    >
                                        <X className="w-3.5 h-3.5" />
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Interactive Services Grid */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                            {filteredServices.map((service) => {
                                const isSelected = selectedService === service.id;
                                const subCount = service.subcategories?.length || 0;

                                return (
                                    <button
                                        key={service.id}
                                        type="button"
                                        onClick={() => handleServiceChange(service.id)}
                                        className={`group relative text-left p-4 rounded-xl border transition-all duration-200 cursor-pointer flex flex-col justify-between min-h-[110px] ${
                                            isSelected
                                                ? 'bg-gradient-to-br from-amber-50/80 via-yellow-50/40 to-white border-amber-400 ring-2 ring-amber-400/30 shadow-xs'
                                                : 'bg-white hover:bg-gray-50/80 border-gray-200 hover:border-gray-300'
                                        }`}
                                    >
                                        <div className="flex items-start justify-between w-full gap-2">
                                            <div
                                                className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${
                                                    isSelected
                                                        ? 'bg-[#FFDB58] text-gray-950 font-bold'
                                                        : 'bg-gray-100 text-gray-600 group-hover:bg-amber-100/60 group-hover:text-amber-900'
                                                }`}
                                            >
                                                <Briefcase className="w-4.5 h-4.5" />
                                            </div>

                                            {isSelected && (
                                                <span className="flex items-center justify-center w-5 h-5 rounded-full bg-amber-500 text-white shrink-0 shadow-xs">
                                                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                                                </span>
                                            )}
                                        </div>

                                        <div className="mt-2.5">
                                            <h3 className={`text-sm font-bold line-clamp-1 ${isSelected ? 'text-gray-950' : 'text-gray-800'}`}>
                                                {service.serviceName}
                                            </h3>
                                            <p className="text-[11px] text-gray-500 mt-0.5">
                                                {subCount} {subCount === 1 ? 'specialization' : 'specializations'}
                                            </p>
                                        </div>
                                    </button>
                                );
                            })}
                        </div>

                        {filteredServices.length === 0 && (
                            <div className="py-8 text-center text-gray-500 text-xs">
                                No service categories match "{searchQuery}". Try a different keyword.
                            </div>
                        )}
                    </div>

                    {/* SECTION 2: SPECIALIZATIONS / SUBCATEGORIES */}
                    {currentService && (
                        <div className="bg-white rounded-2xl p-5 sm:p-7 border border-gray-200/90 shadow-xs">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
                                <div className="text-start">
                                    <div className="flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-900 text-xs font-bold flex items-center justify-center">
                                            2
                                        </span>
                                        <h2 className="text-lg font-bold text-gray-900">
                                            Specializations in {currentService.serviceName}
                                        </h2>
                                    </div>
                                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                        Choose all specializations you are qualified to carry out.
                                    </p>
                                </div>

                                <div className="flex items-center gap-2 shrink-0">
                                    <Badge
                                        variant="outline"
                                        className="text-xs font-bold bg-amber-50 text-amber-900 border-amber-300 px-2.5 py-1"
                                    >
                                        {selectedSubcategories.length} of {filteredSubcategories.length} selected
                                    </Badge>

                                    <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        onClick={handleSelectAllSubcategories}
                                        className="text-xs font-semibold text-gray-700 hover:text-gray-950 hover:bg-gray-100 rounded-lg cursor-pointer"
                                    >
                                        {selectedSubcategories.length === filteredSubcategories.length
                                            ? 'Deselect All'
                                            : 'Select All'}
                                    </Button>
                                </div>
                            </div>

                            {/* Subcategories grid */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                                {filteredSubcategories.map((subcategory) => {
                                    const isSelected = selectedSubcategories.includes(subcategory.id);
                                    const offeringsCount = subcategory.subServices?.length || 0;

                                    return (
                                        <button
                                            key={subcategory.id}
                                            type="button"
                                            onClick={() => handleSubcategoryClick(subcategory.id)}
                                            className={`p-3.5 rounded-xl border text-left transition-all duration-200 cursor-pointer flex items-center justify-between gap-2.5 ${
                                                isSelected
                                                    ? 'bg-amber-50/70 border-amber-400 text-gray-950 font-semibold shadow-2xs'
                                                    : 'bg-white hover:bg-gray-50 border-gray-200 text-gray-700'
                                            }`}
                                        >
                                            <div className="min-w-0">
                                                <p className="text-xs sm:text-sm font-semibold truncate">
                                                    {subcategory.name}
                                                </p>
                                                <p className="text-[11px] text-gray-500 mt-0.5">
                                                    {offeringsCount} {offeringsCount === 1 ? 'task' : 'tasks'}
                                                </p>
                                            </div>

                                            <div
                                                className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 border transition-colors ${
                                                    isSelected
                                                        ? 'bg-[#FFDB58] border-amber-400 text-gray-950 font-bold'
                                                        : 'border-gray-300 bg-white'
                                                }`}
                                            >
                                                {isSelected && <Check className="w-3.5 h-3.5 stroke-[3]" />}
                                            </div>
                                        </button>
                                    );
                                })}
                            </div>

                            {filteredSubcategories.length === 0 && (
                                <div className="py-6 text-center text-xs text-gray-500">
                                    No specializations found for this category.
                                </div>
                            )}
                        </div>
                    )}

                    {/* SECTION 3: SPECIFIC DELIVERABLES & SUB-SERVICES */}
                    {selectedSubcategories.length > 0 && (
                        <div className="bg-white rounded-2xl p-5 sm:p-7 border border-gray-200/90 shadow-xs">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-5">
                                <div className="text-start">
                                    <div className="flex items-center gap-2">
                                        <span className="w-6 h-6 rounded-full bg-amber-100 text-amber-900 text-xs font-bold flex items-center justify-center">
                                            3
                                        </span>
                                        <h2 className="text-lg font-bold text-gray-900">
                                            Select Specific Offerings & Deliverables
                                        </h2>
                                    </div>
                                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                                        Clients will be able to book you directly for these specific tasks.
                                    </p>
                                </div>

                                <Badge
                                    variant="outline"
                                    className="self-start sm:self-center text-xs font-bold bg-emerald-50 text-emerald-800 border-emerald-300 px-3 py-1"
                                >
                                    {selectedSubServices.length} deliverables selected
                                </Badge>
                            </div>

                            <div className="space-y-6">
                                {filteredSubcategories
                                    .filter((sub) => selectedSubcategories.includes(sub.id))
                                    .map((subcategory) => {
                                        const subServices = subcategory.subServices || [];
                                        if (subServices.length === 0) return null;

                                        const allSubSelected = subServices.every((ss) =>
                                            selectedSubServices.includes(ss.id)
                                        );

                                        return (
                                            <div
                                                key={subcategory.id}
                                                className="border border-gray-100 rounded-xl p-4 bg-gray-50/40"
                                            >
                                                <div className="flex items-center justify-between mb-3 pb-2 border-b border-gray-200/60">
                                                    <div className="flex items-center gap-2 text-start">
                                                        <Sparkles className="w-4 h-4 text-amber-600" />
                                                        <h4 className="text-xs sm:text-sm font-bold text-gray-900">
                                                            {subcategory.name}
                                                        </h4>
                                                    </div>

                                                    <button
                                                        type="button"
                                                        onClick={() => handleToggleAllForSubcategory(subcategory)}
                                                        className="text-xs text-amber-700 hover:text-amber-900 font-semibold cursor-pointer"
                                                    >
                                                        {allSubSelected ? 'Deselect all' : 'Select all'}
                                                    </button>
                                                </div>

                                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                                    {subServices.map((subService) => {
                                                        const isSelected = selectedSubServices.includes(subService.id);

                                                        return (
                                                            <button
                                                                key={subService.id}
                                                                type="button"
                                                                onClick={() => handleSubServiceClick(subService.id)}
                                                                className={`p-3 rounded-lg border text-left flex items-start justify-between gap-3 transition-all cursor-pointer ${
                                                                    isSelected
                                                                        ? 'bg-white border-amber-400 shadow-2xs text-gray-950 font-medium ring-1 ring-amber-300/40'
                                                                        : 'bg-white/80 hover:bg-white border-gray-200 text-gray-600'
                                                                }`}
                                                            >
                                                                <div className="min-w-0">
                                                                    <p className="text-xs sm:text-sm font-medium line-clamp-1">
                                                                        {subService.name}
                                                                    </p>
                                                                    {subService.price && (
                                                                        <span className="inline-block mt-1 text-[11px] font-bold text-amber-800 bg-amber-100/60 px-2 py-0.5 rounded-full">
                                                                            ₦{subService.price.toLocaleString()}
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                <div
                                                                    className={`w-4 h-4 rounded mt-0.5 flex items-center justify-center shrink-0 border ${
                                                                        isSelected
                                                                            ? 'bg-[#FFDB58] border-amber-400 text-gray-950'
                                                                            : 'border-gray-300'
                                                                    }`}
                                                                >
                                                                    {isSelected && (
                                                                        <Check className="w-3 h-3 stroke-[3]" />
                                                                    )}
                                                                </div>
                                                            </button>
                                                        );
                                                    })}
                                                </div>
                                            </div>
                                        );
                                    })}
                            </div>
                        </div>
                    )}
                </div>

                {/* Right Column: Sticky Selection Summary & CTA Panel */}
                <div className="lg:col-span-4 sticky top-6 space-y-5">
                    {/* Summary Card */}
                    <div className="bg-white rounded-2xl p-6 border border-gray-200/90 shadow-xs text-start">
                        <div className="flex items-center gap-2 pb-4 border-b border-gray-100">
                            <ListChecks className="w-5 h-5 text-amber-600" />
                            <h3 className="font-bold text-gray-900 text-base">
                                Application Summary
                            </h3>
                        </div>

                        <div className="py-4 space-y-4">
                            {/* Primary Category */}
                            <div>
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                                    Primary Trade
                                </span>
                                <div className="mt-1 flex items-center gap-2">
                                    <div className="w-2.5 h-2.5 rounded-full bg-amber-500" />
                                    <p className="text-sm font-bold text-gray-900 truncate">
                                        {currentService?.serviceName || 'No trade selected'}
                                    </p>
                                </div>
                            </div>

                            {/* Specializations count */}
                            <div>
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                                    Specializations
                                </span>
                                <p className="text-sm font-bold text-gray-900 mt-1">
                                    {selectedSubcategories.length} chosen
                                </p>
                                {selectedSubcategories.length > 0 && (
                                    <div className="flex flex-wrap gap-1.5 mt-2">
                                        {filteredSubcategories
                                            .filter((s) => selectedSubcategories.includes(s.id))
                                            .slice(0, 4)
                                            .map((sub) => (
                                                <span
                                                    key={sub.id}
                                                    className="text-[11px] bg-gray-100 text-gray-700 px-2 py-0.5 rounded-md font-medium"
                                                >
                                                    {sub.name}
                                                </span>
                                            ))}
                                        {selectedSubcategories.length > 4 && (
                                            <span className="text-[11px] bg-amber-50 text-amber-800 font-bold px-2 py-0.5 rounded-md">
                                                +{selectedSubcategories.length - 4} more
                                            </span>
                                        )}
                                    </div>
                                )}
                            </div>

                            {/* Subservices count */}
                            <div>
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-gray-400">
                                    Deliverable Tasks
                                </span>
                                <p className="text-sm font-bold text-gray-900 mt-1">
                                    {selectedSubServices.length} offerings active
                                </p>
                            </div>
                        </div>

                        {/* Progress checklist */}
                        <div className="p-3.5 bg-gray-50 rounded-xl space-y-2 text-xs border border-gray-100">
                            <div className="flex items-center gap-2">
                                {selectedService ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4 h-4 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={selectedService ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Select primary trade
                                </span>
                            </div>

                            <div className="flex items-center gap-2">
                                {selectedSubcategories.length > 0 ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4 h-4 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={selectedSubcategories.length > 0 ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Pick at least 1 specialization
                                </span>
                            </div>

                            <div className="flex items-center gap-2">
                                {selectedSubServices.length > 0 ? (
                                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                ) : (
                                    <div className="w-4 h-4 rounded-full border border-gray-300 shrink-0" />
                                )}
                                <span className={selectedSubServices.length > 0 ? 'text-gray-900 font-medium' : 'text-gray-500'}>
                                    Choose specific deliverables
                                </span>
                            </div>
                        </div>

                        {/* Primary Continue Button */}
                        <div className="mt-5">
                            <Button
                                onClick={handleContinue}
                                disabled={!isReadyToContinue}
                                className={`w-full py-5 rounded-xl font-bold text-sm shadow-xs flex items-center justify-center gap-2 transition-all cursor-pointer ${
                                    isReadyToContinue
                                        ? 'bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-extrabold ring-2 ring-amber-300/50'
                                        : 'bg-gray-200 text-gray-400 cursor-not-allowed'
                                }`}
                            >
                                <span>Continue to Proof & KYC</span>
                                <ArrowRight className="w-4 h-4" />
                            </Button>
                        </div>
                    </div>

                    {/* Pro Tip Card */}
                    <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-500/10 via-yellow-500/5 to-amber-500/15 border border-amber-300/70 text-start">
                        <div className="flex items-center gap-2 text-amber-900 font-bold text-xs mb-1.5">
                            <TrendingUp className="w-4 h-4 text-amber-700" />
                            <span>Algorithm Recommendation</span>
                        </div>
                        <p className="text-xs text-gray-700 leading-relaxed">
                            Providers who configure at least <strong>3 specializations</strong> receive up to <strong>65% more direct bookings</strong> from local clients.
                        </p>
                    </div>
                </div>
            </div>

            {/* Sticky Mobile Bottom Bar */}
            <div className="lg:hidden fixed bottom-0 left-0 right-0 p-3 bg-white/95 backdrop-blur-md border-t border-gray-200 shadow-lg z-40 flex items-center justify-between gap-3">
                <div className="text-start">
                    <p className="text-xs font-bold text-gray-900">
                        {selectedSubServices.length} services selected
                    </p>
                    <p className="text-[11px] text-gray-500">
                        {currentService?.serviceName || 'No trade'}
                    </p>
                </div>

                <Button
                    onClick={handleContinue}
                    disabled={!isReadyToContinue}
                    className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold px-5 py-2.5 rounded-xl text-xs flex items-center gap-1.5 shadow-xs cursor-pointer"
                >
                    <span>Continue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                </Button>
            </div>
        </div>
    );
}