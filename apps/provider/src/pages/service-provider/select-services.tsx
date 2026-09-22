import { useState, useEffect } from 'react';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Header } from "@/components/ui/header.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNavigate } from "react-router-dom";
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { BrandLoader } from "@/components/auth/BrandLoader";
import { toast } from 'sonner';
import type {SubService , Subcategory} from "../../../interfaces/interfaces.ts";

interface CatalogService {
    id: string;
    serviceName: string;
    description: string;
    image?: string;
    subcategories: Subcategory[];
}

function SelectServicesPage() {
    const navigate = useNavigate();
    const [services, setServices] = useState<CatalogService[]>([]);
    const [loading, setLoading] = useState(true);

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
        } catch (error) {
            console.error('Error fetching services:', error);
            toast.error('Failed to load services');
        } finally {
            setLoading(false);
        }
    };

    // Get the current service object
    const currentService = services.find(s => s.id === selectedService);

    // Get filtered subcategories based on selected service
    const filteredSubcategories: Subcategory[] = currentService?.subcategories || [];

    // Get filtered subservices based on selected subcategories
    const filteredSubServices: SubService[] = filteredSubcategories
        .filter(sub => selectedSubcategories.includes(sub.id))
        .flatMap(sub => sub.subServices || []);

    // Handle service selection (only one can be selected)
    const handleServiceChange = (serviceId: string) => {
        setSelectedService(serviceId);
        // Reset subcategories and subservices when service changes
        setSelectedSubcategories([]);
        setSelectedSubServices([]);
    };

    // Handle subcategory selection (multiple allowed)
    const handleSubcategoryClick = (subcategoryId: string) => {
        setSelectedSubcategories(prev => {
            if (prev.includes(subcategoryId)) {
                // Remove if already selected
                // Also remove related subservices
                const subcategory = filteredSubcategories.find(s => s.id === subcategoryId);
                const subServiceIds = subcategory?.subServices?.map(ss => ss.id) || [];
                setSelectedSubServices(prevSS =>
                    prevSS.filter(id => !subServiceIds.includes(id))
                );
                return prev.filter(id => id !== subcategoryId);
            } else {
                // Add if not selected
                return [...prev, subcategoryId];
            }
        });
    };

    // Handle subservice selection (multiple allowed)
    const handleSubServiceClick = (subServiceId: string) => {
        setSelectedSubServices(prev => {
            if (prev.includes(subServiceId)) {
                // Remove if already selected
                return prev.filter(id => id !== subServiceId);
            } else {
                // Add if not selected
                return [...prev, subServiceId];
            }
        });
    };

    // Navigate to next page with selected data
    const handleContinue = () => {
        if (!selectedService || selectedSubcategories.length === 0 || selectedSubServices.length === 0) {
            alert('Please select at least one service, subcategory, and subservice');
            return;
        }

        // Create URL search params
        const params = new URLSearchParams();
        params.append('service', selectedService);
        params.append('subcategories', selectedSubcategories.join(','));
        params.append('subservices', selectedSubServices.join(','));

        navigate(`/service-provider/service-verification/upload-work-proof?${params.toString()}`);
    };

    // Loading state
    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen">
                <BrandLoader size="md" message="Loading services..." />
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
                            <BreadcrumbPage>Select Service</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'Select Service'} />

            {/* Service Selection */}
            <div>
                <Select value={selectedService || undefined} onValueChange={handleServiceChange}>
                    <SelectTrigger className="lg:w-[500px] w-full">
                        <SelectValue placeholder="---Select Option---" />
                    </SelectTrigger>
                    <SelectContent>
                        {services.map((service) => (
                            <SelectItem value={service.id} key={service.id}>
                                {service.serviceName}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
            </div>

            {/* Subcategory Selection - Only show if service is selected */}
            {selectedService && (
                <div className={'py-6'}>
                    <p className={'text-md text-start py-4'}>
                        Select category ({selectedSubcategories.length} selected)
                    </p>

                    <div className={'grid lg:grid-cols-6 gap-2 grid-cols-2 md:grid-cols-3'}>
                        {filteredSubcategories.map((subcategory) => {
                            const isSelected = selectedSubcategories.includes(subcategory.id);
                            return (
                                <div
                                    key={subcategory.id}
                                    onClick={() => handleSubcategoryClick(subcategory.id)}
                                    className={`
                                        group rounded-4xl py-3 px-6 border border-1 
                                        cursor-pointer transition-colors duration-200 
                                        text-center flex items-center justify-center
                                        ${isSelected
                                        ? 'bg-[#E6C34F] border-[#E6C34F] text-gray-800'
                                        : 'border-[#E6C34F] hover:bg-[#E6C34F]'
                                    }
                                    `}
                                >
                                    <p className={isSelected ? 'text-gray-800' : 'group-hover:text-gray-800'}>
                                        {subcategory.name}
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* SubService Selection - Only show if subcategories are selected */}
            {selectedSubcategories.length > 0 && (
                <div className={'py-6'}>
                    <p className={'text-md text-start py-4'}>
                        Select Sub-services ({selectedSubServices.length} selected)
                    </p>

                    <div className={'grid lg:grid-cols-6 gap-2 grid-cols-2 md:grid-cols-3'}>
                        {filteredSubServices.map((subService) => {
                            const isSelected = selectedSubServices.includes(subService.id);
                            return (
                                <div
                                    key={subService.id}
                                    onClick={() => handleSubServiceClick(subService.id)}
                                    className={`
                                        group rounded-3xl py-3 px-6 border border-1 
                                        cursor-pointer transition-colors duration-200
                                        text-center flex items-center justify-center
                                        ${isSelected
                                        ? 'bg-[#E6C34F] border-[#E6C34F] text-gray-800'
                                        : 'border-[#E6C34F] hover:bg-[#E6C34F]'
                                    }
                                    `}
                                >
                                    <p className={isSelected ? 'text-gray-800' : 'group-hover:text-gray-800'}>
                                        {subService.name}
                                    </p>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* Continue Button */}
            <div className={'flex justify-start lg:max-w-[400px] py-4 w-full'}>
                <Button
                    className={'bg-[#E6C34F] px-15 py-5 w-full'}
                    onClick={handleContinue}
                    disabled={!selectedService || selectedSubcategories.length === 0 || selectedSubServices.length === 0}
                >
                    Continue
                </Button>
            </div>
        </div>
    );
}

export default SelectServicesPage;