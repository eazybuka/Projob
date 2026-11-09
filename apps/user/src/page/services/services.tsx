import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import { useState, useMemo, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNavigate, useSearchParams } from "react-router-dom";
import { MapPin } from "lucide-react";
import { BrandLoader } from "@/components/auth/BrandLoader";
import { collection, getDocs } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { toast } from 'sonner';

interface ServiceCategory {
    id: string;
    image:string;
    serviceName: string;
    description: string;
}

function ServicesPage() {
    const navigate = useNavigate();
    // The search lives in ?search= so the dashboard search can hand it over.
    const [searchParams, setSearchParams] = useSearchParams();
    const searchTerm = searchParams.get("search") || "";
    const setSearchTerm = (value: string) =>
        setSearchParams(value ? { search: value } : {}, { replace: true });
    const [services, setServices] = useState<ServiceCategory[]>([]);
    const [loading, setLoading] = useState(true);

    // Fetch services from Firebase
    useEffect(() => {
        fetchServices();
    }, []);

    const fetchServices = async () => {
        try {
            setLoading(true);
            const querySnapshot = await getDocs(collection(db, 'services-catalog'));
            const servicesData: ServiceCategory[] = [];

            querySnapshot.forEach((doc) => {
                const data = doc.data();
                servicesData.push({
                    id: doc.id,
                    image: data.image || '',
                    serviceName: data.serviceName || '',
                    description: data.description || ''
                });
            });

            setServices(servicesData);
        } catch (error) {
            console.error('Error fetching services:', error);
            toast.error('Failed to load services');
        } finally {
            setLoading(false);
        }
    };

    // Filter services based on search
    const filteredServices = useMemo(() => {
        if (!searchTerm) return services;

        return services.filter(service =>
            service.serviceName.toLowerCase().includes(searchTerm.toLowerCase()) ||
            service.description.toLowerCase().includes(searchTerm.toLowerCase())
        );
    }, [searchTerm, services]);

    // Handle search
    const handleSearch = (value: string) => {
        setSearchTerm(value);
    };

    // Clear search
    const handleClearSearch = () => {
        setSearchTerm("");
    };

    // Loading state
    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center h-screen">
                <BrandLoader size="md" message="Loading services..." />
            </div>
        );
    }

    return (
        <div className="w-full px-2.5 sm:px-4 md:px-6 pb-16 space-y-6">
            {/* Page Header */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2">
                <div>
                    <div className="flex items-center gap-2">
                        <h1 className="text-2xl font-black text-gray-900 tracking-tight">On-Demand Services</h1>
                        <span className="text-xs font-bold px-2.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                            {filteredServices.length} {filteredServices.length === 1 ? "service" : "services"}
                        </span>
                    </div>
                    <p className="text-xs sm:text-sm text-gray-500 mt-1">
                        Browse vetted professionals across home repairs, personal styling, cleaning, and catering.
                    </p>
                </div>

                {/* Search Bar */}
                <div className="w-full md:w-80">
                    <Input
                        placeholder="Search services..."
                        rightIcon={
                            searchTerm ? (
                                <FaX
                                    size={10}
                                    className="cursor-pointer text-gray-400 hover:text-gray-600"
                                    onClick={handleClearSearch}
                                />
                            ) : null
                        }
                        leftIcon={<FaSearch size={14} className="text-amber-500" />}
                        value={searchTerm}
                        onChange={(e) => handleSearch(e.target.value)}
                        className="bg-white rounded-xl border-slate-200 shadow-2xs text-xs"
                    />
                </div>
            </div>

            {/* Empty State */}
            {filteredServices.length === 0 && (
                <div className="card-modern rounded-3xl p-12 text-center max-w-md mx-auto my-12 border-dashed border-amber-200">
                    <div className="w-16 h-16 rounded-2xl bg-amber-50 border border-amber-200/80 flex items-center justify-center text-amber-600 mx-auto mb-4">
                        <MapPin className="h-8 w-8" />
                    </div>
                    <h3 className="text-lg font-bold text-gray-900 mb-1.5">
                        No Services Found
                    </h3>
                    <p className="text-xs sm:text-sm text-gray-500 mb-6 leading-relaxed">
                        {searchTerm
                            ? `We couldn't find any services matching "${searchTerm}". Try checking your spelling or search another keyword.`
                            : "There are currently no services listed in the catalog. Please check back soon."}
                    </p>
                    {searchTerm && (
                        <Button
                            onClick={handleClearSearch}
                            className="bg-[#FFDB58] hover:bg-amber-400 text-gray-950 font-bold text-xs px-6 py-2.5 rounded-xl shadow-xs cursor-pointer"
                        >
                            Reset & View All Services
                        </Button>
                    )}
                </div>
            )}

            {/* Services Grid */}
            {filteredServices.length > 0 && (
                <div className="grid lg:grid-cols-3 gap-6 md:grid-cols-2 grid-cols-1">
                    {filteredServices.map((service) => (
                        <Card
                            key={service.id}
                            className="card-modern rounded-2xl p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer bg-white flex flex-col justify-between"
                            onClick={() => navigate(`/services/service/${service.id}`)}
                        >
                            <CardContent className="p-0 flex flex-col h-full justify-between">
                                <div>
                                    {/* Image Container */}
                                    <div className="relative overflow-hidden group h-48 bg-gradient-to-br from-amber-100/50 to-yellow-100/50 flex items-center justify-center">
                                        <img
                                            src={service.image || "https://images.unsplash.com/photo-1581578731548-c64695cc6952?auto=format&fit=crop&w=600&q=80"}
                                            alt={service.serviceName}
                                            className="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-500"
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent opacity-60 group-hover:opacity-40 transition-opacity" />
                                        <div className="absolute top-3 left-3 bg-white/95 backdrop-blur-xs px-2.5 py-1 rounded-full shadow-2xs">
                                            <span className="text-[11px] font-bold text-amber-700 uppercase tracking-wider">
                                                Verified Pro
                                            </span>
                                        </div>
                                    </div>

                                    {/* Service Details */}
                                    <div className="p-5 space-y-2">
                                        <h3 className="text-start font-bold text-lg text-gray-900 group-hover:text-amber-700 transition-colors line-clamp-1">
                                            {service.serviceName}
                                        </h3>

                                        <p className="text-start text-gray-600 text-xs sm:text-sm leading-relaxed line-clamp-2">
                                            {service.description}
                                        </p>
                                    </div>
                                </div>

                                <div className="p-5 pt-0">
                                    <Button
                                        className="bg-[#FFDB58] text-gray-950 w-full cursor-pointer hover:bg-amber-400 font-bold text-xs h-10 rounded-xl shadow-xs transition-all"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            navigate(`/services/service/${service.id}`);
                                        }}
                                    >
                                        View Service & Book
                                    </Button>
                                </div>
                            </CardContent>
                        </Card>
                    ))}
                </div>
            )}
        </div>
    );
}

export default ServicesPage;