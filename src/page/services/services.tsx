import { Header } from "@/components/ui/header.tsx";
import { Input } from "@/components/ui/input.tsx";
import { FaX } from "react-icons/fa6";
import { FaSearch } from "react-icons/fa";
import { useState, useMemo, useEffect } from "react";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNavigate } from "react-router-dom";
import { MapPin, Loader2 } from "lucide-react";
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
    const [searchTerm, setSearchTerm] = useState("");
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
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
                <p className="mt-3 text-gray-600">Loading services...</p>
            </div>
        );
    }

    return (
        <div className="px-4 lg:px-6">
            <Header
                leftSide={
                    <Input
                        placeholder="Search services..."
                        rightIcon={
                            searchTerm ? (
                                <FaX
                                    size={10}
                                    className="cursor-pointer"
                                    onClick={handleClearSearch}
                                />
                            ) : null
                        }
                        leftIcon={<FaSearch size={15} />}
                        value={searchTerm}
                        onChange={(e) => handleSearch(e.target.value)}
                    />
                }
                EnableProfile
            />

            <Header
                leftSide={
                    <div className="flex items-center gap-2">
                        <p className="text-xl font-semibold">Available Services</p>
                        <span className="text-sm text-gray-500">
                            ({filteredServices.length} services)
                        </span>
                    </div>
                }
            />

            {/* Empty State */}
            {filteredServices.length === 0 && (
                <div className="flex flex-col items-center justify-center py-20">
                    <MapPin className="h-16 w-16 text-gray-300 mb-4" />
                    <h3 className="text-xl font-semibold text-gray-700 mb-2">
                        No Services Found
                    </h3>
                    <p className="text-gray-500 mb-4">
                        {searchTerm
                            ? `No services match "${searchTerm}"`
                            : "No services available"}
                    </p>
                    {searchTerm && (
                        <Button
                            onClick={handleClearSearch}
                            className="bg-[#FFDB58] hover:bg-[#ffd13d]"
                        >
                            Clear Search
                        </Button>
                    )}
                </div>
            )}

            {/* Services Grid */}
            {filteredServices.length > 0 && (
                <>
                    <div className="mb-4 text-sm text-gray-600">
                        Showing {filteredServices.length} service
                        {filteredServices.length !== 1 ? "s" : ""}{" "}
                        {searchTerm && `matching "${searchTerm}"`}
                    </div>

                    <div className="grid lg:grid-cols-3 gap-5 mt-4 md:grid-cols-2 grid-cols-1">
                        {filteredServices.map((service) => (
                            <Card
                                key={service.id}
                                className="p-0 overflow-hidden hover:shadow-xl transition-all duration-300 hover:-translate-y-1 cursor-pointer"
                            >
                                <CardContent className="p-0 bg-gradient-to-br from-amber-50 to-yellow-50 rounded-lg">
                                    {/* Image Placeholder */}
                                    <div className="relative overflow-hidden group">
                                        <div className="w-full h-[180px] bg-gradient-to-br from-amber-100 to-yellow-200 flex items-center justify-center">
                                            <img src={`${service.image}`} alt={service.serviceName} />
                                        </div>
                                        <div className="absolute inset-0 bg-black/0 group-hover:bg-black/10 transition-all duration-300"></div>
                                    </div>

                                    {/* Service Details */}
                                    <div className="p-5">
                                        <h3 className="text-start font-bold text-lg mb-2 text-gray-800">
                                            {service.serviceName}
                                        </h3>

                                        <p className="text-start text-gray-600 text-sm mb-4 line-clamp-3">
                                            {service.description}
                                        </p>

                                        <Button
                                            className="bg-[#FFDB58] text-gray-800 w-full cursor-pointer hover:bg-[#ffd13d] font-semibold"
                                            onClick={() =>
                                                navigate(`/services/service/${service.id}`)
                                            }
                                        >
                                            View Service
                                        </Button>
                                    </div>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                </>
            )}
        </div>
    );
}

export default ServicesPage;