import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, getDocs } from 'firebase/firestore';
import { db } from '../../../config/firebase.js';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Loader2, Plus, Search, Eye, Trash2, Edit } from 'lucide-react';
import { toast } from 'sonner';



function ServicesPage() {
    const navigate = useNavigate();
    const [services, setServices] = useState([]);
    const [filteredServices, setFilteredServices] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');

    useEffect(() => {
        fetchServices();
    }, []);

    useEffect(() => {
        if (searchTerm) {
            setFilteredServices(
                services.filter(service =>
                    service.serviceName.toLowerCase().includes(searchTerm.toLowerCase()) ||
                    service.description.toLowerCase().includes(searchTerm.toLowerCase())
                )
            );
        } else {
            setFilteredServices(services);
        }
    }, [searchTerm, services]);

    const fetchServices = async () => {
        try {
            const querySnapshot = await getDocs(collection(db, 'services-catalog'));
            const servicesData = [];

            querySnapshot.forEach((doc) => {
                servicesData.push({ id: doc.id, ...doc.data() } );
            });

            setServices(servicesData);
            setFilteredServices(servicesData);
        } catch (error) {
            console.error('Error fetching services:', error);
            toast.error('Failed to load services');
        } finally {
            setLoading(false);
        }
    };

    const getTotalSubServices = (service) => {
        return service.subcategories?.reduce((total, subcat) => {
            return total + (subcat.subServices?.length || 0);
        }, 0) || 0;
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 p-6">
            <div className="max-w-7xl mx-auto">
                {/* Header */}
                <div className="mb-8">
                    <div className="flex items-center justify-between mb-6">
                        <div>
                            <h1 className="text-3xl font-bold text-gray-900">Services Management</h1>
                            <p className="text-gray-600 mt-1">Manage your service catalog</p>
                        </div>
                        <Button
                            onClick={() => navigate('add')}
                            className="bg-gradient-to-r from-[#FFDB58] to-[#FFD700] hover:from-[#FFD700] hover:to-[#FFDB58] text-gray-900 font-semibold shadow-lg"
                        >
                            <Plus className="w-4 h-4 mr-2" />
                            Add New Service
                        </Button>
                    </div>

                    {/* Search Bar */}
                    <div className="relative">
                        <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400 w-5 h-5" />
                        <Input
                            placeholder="Search services..."
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                            className="pl-10 bg-white border-gray-300 shadow-sm"
                        />
                    </div>
                </div>

                {/* Stats Cards */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
                    <Card className="bg-gradient-to-br from-blue-500 to-blue-600 text-white border-0">
                        <CardContent className="p-6">
                            <p className="text-blue-100 text-sm">Total Services</p>
                            <p className="text-4xl font-bold mt-2">{services.length}</p>
                        </CardContent>
                    </Card>
                    <Card className="bg-gradient-to-br from-green-500 to-green-600 text-white border-0">
                        <CardContent className="p-6">
                            <p className="text-green-100 text-sm">Categories</p>
                            <p className="text-4xl font-bold mt-2">
                                {services.reduce((total, s) => total + (s.subcategories?.length || 0), 0)}
                            </p>
                        </CardContent>
                    </Card>
                    <Card className="bg-gradient-to-br from-purple-500 to-purple-600 text-white border-0">
                        <CardContent className="p-6">
                            <p className="text-purple-100 text-sm">Sub-Services</p>
                            <p className="text-4xl font-bold mt-2">
                                {services.reduce((total, s) => total + getTotalSubServices(s), 0)}
                            </p>
                        </CardContent>
                    </Card>
                </div>

                {/* Services Grid */}
                {filteredServices.length === 0 ? (
                    <Card className="p-12 text-center">
                        <div className="flex flex-col items-center">
                            <div className="w-16 h-16 bg-gray-100 rounded-full flex items-center justify-center mb-4">
                                <Search className="w-8 h-8 text-gray-400" />
                            </div>
                            <h3 className="text-xl font-semibold text-gray-900 mb-2">No services found</h3>
                            <p className="text-gray-600 mb-6">
                                {searchTerm ? `No results for "${searchTerm}"` : 'Get started by creating your first service'}
                            </p>
                            {!searchTerm && (
                                <Button
                                    onClick={() => navigate('add')}
                                    className="bg-[#FFDB58] hover:bg-[#FFD700] text-gray-900"
                                >
                                    <Plus className="w-4 h-4 mr-2" />
                                    Create Service
                                </Button>
                            )}
                        </div>
                    </Card>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                        {filteredServices.map((service) => (
                            <Card
                                key={service.id}
                                className="group hover:shadow-2xl transition-all duration-300 hover:-translate-y-1 overflow-hidden border-2 border-transparent hover:border-[#FFDB58]"
                            >
                                <CardContent className="p-0">
                                    {/* Image */}
                                    <div className="relative h-48 bg-gradient-to-br from-amber-100 to-yellow-200 overflow-hidden">
                                        {service.image ? (
                                            <img
                                                src={service.image}
                                                alt={service.serviceName}
                                                className="w-full h-full object-cover group-hover:scale-110 transition-transform duration-300"
                                            />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center">
                                                <span className="text-6xl">💇</span>
                                            </div>
                                        )}
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/20 to-transparent" />
                                        <div className="absolute top-3 right-3">
                                            <Badge className="bg-white/90 text-gray-900 backdrop-blur-sm">
                                                {service.subcategories?.length || 0} categories
                                            </Badge>
                                        </div>
                                    </div>

                                    {/* Content */}
                                    <div className="p-6">
                                        <h3 className="text-xl font-bold text-gray-900 mb-2 line-clamp-1">
                                            {service.serviceName}
                                        </h3>
                                        <p className="text-gray-600 text-sm mb-4 line-clamp-2">
                                            {service.description}
                                        </p>

                                        <div className="flex items-center gap-2 mb-4">
                                            <Badge variant="outline" className="text-xs">
                                                {getTotalSubServices(service)} sub-services
                                            </Badge>
                                        </div>

                                        {/* Action Buttons */}
                                        <div className="flex gap-2">
                                            <Button
                                                onClick={() => navigate(`/services/edit/${service.id}`)}
                                                className="flex-1 bg-blue-600 hover:bg-blue-700 text-white"
                                                size="sm"
                                            >
                                                <Eye className="w-4 h-4 mr-1" />
                                                View
                                            </Button>
                                            <Button
                                                onClick={() => navigate(`/edit/${service.id}`)}
                                                variant="outline"
                                                className="border-amber-400 text-amber-600 hover:bg-amber-50"
                                                size="sm"
                                            >
                                                <Edit className="w-4 h-4" />
                                            </Button>

                                        </div>
                                    </div>
                                </CardContent>
                            </Card>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
}

export default ServicesPage;