import { useState, useEffect } from 'react';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue
} from "@/components/ui/select.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { useNavigate } from "react-router-dom";
import { Label } from "@/components/ui/label.tsx";
import { useAuth } from "@/context/auth-context.tsx";
import { useServiceProvider } from "@/hooks/use-service-provider.tsx";



interface SubService {
    id: string;
    name: string;
}

interface Subcategory {
    id: string;
    name: string;
    subServices: SubService[];
}

interface VerifiedService {
    id: string;
    name: string;
    subcategories: Subcategory[];
}

export interface SubServiceConfig {
    id: string;
    name: string;
    offersConsultation: boolean;
}

export interface CategoryConfig {
    id: string;
    name: string;
    offersConsultation: boolean;
    subServices: SubServiceConfig[];
}

// Full payload passed to the next page
export interface ExpertisePayload {
    serviceId: string;
    offersConsultation: boolean;
    categories: CategoryConfig[];
}

// ─────────────────────────────────────────────
// Component
// ─────────────────────────────────────────────

function SelectExpertisePage() {
    const navigate = useNavigate();
    const { user } = useAuth();
    const providerId = user?.uid || "";

    const { loading, error, service } = useServiceProvider(providerId);


    const [selectedServiceId, setSelectedServiceId] = useState<string>('');

    /**
     * Global consultation toggle.
     * OFF = provider doesn't offer consultations at all → section hidden.
     * ON  = section opens, provider manages availability per category.
     */
    const [offersConsultation, setOffersConsultation] = useState<boolean>(false);

    /**
     * All categories for the selected service are auto-loaded here.
     * The provider is already a verified expert in ALL of them —
     * they only manage whether they offer consultations per category/sub-service.
     */
    const [categoryConfigs, setCategoryConfigs] = useState<CategoryConfig[]>([]);

    // ── Derived ───────────────────────────────

    const currentService: VerifiedService | undefined =
        service?.verifiedServices?.find((s: VerifiedService) => s.id === selectedServiceId);

    // ── Effects ───────────────────────────────

    /**
     * When the selected service changes, auto-populate ALL its categories and
     * sub-services into state. Consultation defaults to OFF — the provider opts in.
     */
    useEffect(() => {
        if (!currentService) {
            setCategoryConfigs([]);
            return;
        }

        const configs: CategoryConfig[] = (currentService.subcategories || []).map(cat => ({
            id: cat.id,
            name: cat.name,
            offersConsultation: false,
            subServices: (cat.subServices || []).map(ss => ({
                id: ss.id,
                name: ss.name,
                offersConsultation: false,
            })),
        }));

        setCategoryConfigs(configs);
        setOffersConsultation(false);
    }, [selectedServiceId]);

    // ── Handlers ─────────────────────────────

    const handleServiceChange = (serviceId: string) => {
        setSelectedServiceId(serviceId);
    };

    /**
     * Toggles consultation for an entire category.
     * Mirrors the new value down to all sub-services automatically.
     */
    const handleCategoryConsultationToggle = (categoryId: string) => {
        setCategoryConfigs(prev =>
            prev.map(c => {
                if (c.id !== categoryId) return c;
                const newValue = !c.offersConsultation;
                return {
                    ...c,
                    offersConsultation: newValue,
                    subServices: c.subServices.map(ss => ({
                        ...ss,
                        offersConsultation: newValue,
                    })),
                };
            })
        );
    };

    /** Fine-grained toggle for a single sub-service within a category. */
    const handleSubServiceConsultationToggle = (categoryId: string, subServiceId: string) => {
        setCategoryConfigs(prev =>
            prev.map(c => {
                if (c.id !== categoryId) return c;
                return {
                    ...c,
                    subServices: c.subServices.map(ss =>
                        ss.id === subServiceId
                            ? { ...ss, offersConsultation: !ss.offersConsultation }
                            : ss
                    ),
                };
            })
        );
    };

    /** Build the full payload and navigate to the next page. */
    const handleContinue = () => {
        if (!selectedServiceId) {
            alert('Please select a service');
            return;
        }

        const payload: ExpertisePayload = {
            serviceId: selectedServiceId,
            offersConsultation,
            categories: categoryConfigs,
        };

        const params = new URLSearchParams();
        params.append('service', selectedServiceId);
        params.append('data', JSON.stringify(payload));

        navigate(`/field-experts/service-verification/add-details?${params.toString()}`);
    };

    // ── Loading / Error ───────────────────────

    if (loading) {
        return (
            <div className="py-4 flex items-center justify-center">
                <p>Loading services...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="py-4 flex items-center justify-center">
                <p className="text-red-500">Error loading services: {error}</p>
            </div>
        );
    }

    // ── Render ────────────────────────────────

    return (
        <div className="py-4 pb-12 px-2.5 sm:px-4 md:px-6">

            {/* Breadcrumb */}
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/field-experts/service-verification">
                            Service Verification
                        </BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>Select Expertise</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            <Header Title="Select Expertise" />

            {/* ── Step 1: Service selection ── */}
            <div>
                <Label className="py-4">What is your field of expertise?</Label>

                <Select value={selectedServiceId || undefined} onValueChange={handleServiceChange}>
                    <SelectTrigger className="lg:w-[500px] w-full">
                        <SelectValue placeholder="---Select Option---" />
                    </SelectTrigger>

                    <SelectContent>
                        <SelectGroup>
                            {!service?.verifiedServices || service.verifiedServices.length === 0 ? (
                                <SelectItem value="-" disabled>
                                    No services available
                                </SelectItem>
                            ) : (
                                service.verifiedServices.map((item: VerifiedService) => (
                                    <SelectItem key={item.id} value={item.id}>
                                        {item.name}
                                    </SelectItem>
                                ))
                            )}
                        </SelectGroup>
                    </SelectContent>
                </Select>
            </div>

            {/* ── Step 2: Consultation section — only after a service is chosen ── */}
            {selectedServiceId && categoryConfigs.length > 0 && (
                <div className="py-6 border-t border-gray-100 mt-6">

                    {/* Master consultation toggle */}
                    <div className="flex items-start justify-between gap-4 mb-2">
                        <div>
                            <p className="text-md font-medium">Offer Consultations</p>
                            <p className="text-sm text-muted-foreground mt-0.5">
                                As a verified field expert you have knowledge across all categories.
                                Enable this to let clients book consultations with you.
                            </p>
                        </div>
                        <Switch
                            checked={offersConsultation}
                            onCheckedChange={setOffersConsultation}
                            
                        />
                    </div>

                    {/* Per-category breakdown — only visible when master toggle is ON */}
                    {offersConsultation && (
                        <div className="flex flex-col gap-4 mt-6">
                            {/*<p className="text-sm text-muted-foreground mb-1 text-left">*/}
                            {/*    You are verified in all categories below. Choose which ones*/}
                            {/*    you want to offer consultations in.*/}
                            {/*</p>*/}

                            {categoryConfigs.map((category) => (
                                <div
                                    key={category.id}
                                    className={`
                                        rounded-2xl border transition-colors duration-200
                                        ${category.offersConsultation
                                        ? 'border-[#E6C34F] bg-[#E6C34F]/5'
                                        : 'border-gray-200 bg-gray-50'
                                    }
                                    `}
                                >
                                    {/* Category header row */}
                                    <div className="flex items-center justify-between px-5 py-4">
                                        <div>
                                            <p className="text-sm font-semibold">{category.name}</p>
                                            <p className="text-xs text-muted-foreground mt-0.5">
                                                {category.subServices.length} sub-service
                                                {category.subServices.length !== 1 ? 's' : ''}
                                            </p>
                                        </div>

                                        <div className="flex items-center gap-3">
                                            <span className={`text-xs font-medium ${category.offersConsultation ? 'text-[#b89a2e]' : 'text-muted-foreground'}`}>
                                                {category.offersConsultation ? 'Available' : 'Unavailable'}
                                            </span>
                                            <Switch
                                                checked={category.offersConsultation}
                                                onCheckedChange={() =>
                                                    handleCategoryConsultationToggle(category.id)
                                                }
                                            />
                                        </div>
                                    </div>

                                    {/* Sub-services — only visible when this category is ON */}
                                    {category.offersConsultation && category.subServices.length > 0 && (
                                        <div className="border-t border-[#E6C34F]/30 px-5 py-3 flex flex-col gap-2">
                                            {category.subServices.map((ss) => (
                                                <div
                                                    key={ss.id}
                                                    className="flex items-center justify-between py-2"
                                                >
                                                    <p className="text-sm text-gray-700">{ss.name}</p>

                                                    <div className="flex items-center gap-3">
                                                        <span className={`text-xs ${ss.offersConsultation ? 'text-[#b89a2e]' : 'text-muted-foreground'}`}>
                                                            {ss.offersConsultation ? 'On' : 'Off'}
                                                        </span>
                                                        <Switch
                                                            checked={ss.offersConsultation}
                                                            onCheckedChange={() =>
                                                                handleSubServiceConsultationToggle(category.id, ss.id)
                                                            }
                                                        />
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    )}
                </div>
            )}

            {/* ── Continue button ── */}
            <div className="flex justify-start lg:max-w-[400px] py-4 w-full">
                <Button
                    className="bg-[#E6C34F] px-15 py-5 w-full"
                    onClick={handleContinue}
                    disabled={!selectedServiceId}
                >
                    Continue
                </Button>
            </div>

        </div>
    );
}

export default SelectExpertisePage;