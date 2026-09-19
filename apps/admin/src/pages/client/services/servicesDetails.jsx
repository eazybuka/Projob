import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, getDoc, deleteDoc } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    Loader2,
    ArrowLeft,
    Edit,
    Trash2,
    ChevronDown,
    ChevronUp,
    AlertCircle
} from 'lucide-react';
import { toast } from 'sonner';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";







function AdminServiceDetailsPage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [service, setService] = useState(null);
    const [loading, setLoading] = useState(true);
    const [expandedCategories, setExpandedCategories] = useState([]);
    const [showDeleteDialog, setShowDeleteDialog] = useState(false);
    const [deleting, setDeleting] = useState(false);

    useEffect(() => {
        if (id) {
            fetchService();
        }
    }, [id]);

    const fetchService = async () => {
        try {
            const docRef = doc(db, 'services-catalog', id);
            const docSnap = await getDoc(docRef);

            if (docSnap.exists()) {
                setService({ id: docSnap.id, ...docSnap.data() } );
                // Expand all categories by default
                const categoryIds = (docSnap.data().subcategories || []).map((cat) => cat.id);
                setExpandedCategories(categoryIds);
            } else {
                toast.error('Service not found');
                navigate('/admin/services');
            }
        } catch (error) {
            console.error('Error fetching service:', error);
            toast.error('Failed to load service');
        } finally {
            setLoading(false);
        }
    };

    const toggleCategory = (categoryId) => {
        setExpandedCategories(prev =>
            prev.includes(categoryId)
                ? prev.filter(id => id !== categoryId)
                : [...prev, categoryId]
        );
    };

    const handleDelete = async () => {
        setDeleting(true);
        try {
            await deleteDoc(doc(db, 'services-catalog', id));
            toast.success('Service deleted successfully');
            navigate('/services');
        } catch (error) {
            console.error('Error deleting service:', error);
            toast.error('Failed to delete service');
            setDeleting(false);
        }
    };

    const formatPrice = (price) => {
        if (price === null) return 'TBD';
        return new Intl.NumberFormat('en-NG', {
            style: 'currency',
            currency: 'NGN',
            minimumFractionDigits: 0,
        }).format(price);
    };

    if (loading) {
        return (
            <div className="flex items-center justify-center h-screen">
                <Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />
            </div>
        );
    }

    if (!service) {
        return null;
    }

    return (
        <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 p-6">
            <div className="max-w-6xl mx-auto">
                {/* Header */}
                <div className="mb-6">
                    <Button
                        onClick={() => navigate('/services')}
                        variant="ghost"
                        className="mb-4"
                    >
                        <ArrowLeft className="w-4 h-4 mr-2" />
                        Back to Services
                    </Button>

                    <div className="flex items-start justify-between">
                        <div className="flex-1">
                            <h1 className="text-3xl font-bold text-gray-900 mb-2">
                                {service.serviceName}
                            </h1>
                            <p className="text-gray-600">{service.description}</p>
                        </div>
                        <div className="flex gap-2">
                            <Button
                                onClick={() => navigate(`/services/edit/${service.id}`)}
                                className="bg-amber-500 hover:bg-amber-600 text-white"
                            >
                                <Edit className="w-4 h-4 mr-2" />
                                Edit
                            </Button>
                            <Button
                                onClick={() => setShowDeleteDialog(true)}
                                variant="destructive"
                            >
                                <Trash2 className="w-4 h-4 mr-2" />
                                Delete
                            </Button>
                        </div>
                    </div>
                </div>

                {/* Service Image */}
                {service.image && (
                    <Card className="mb-6 overflow-hidden">
                        <img
                            src={service.image}
                            alt={service.serviceName}
                            className="w-full h-64 object-cover"
                        />
                    </Card>
                )}

                {/* Stats */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
                    <Card className="bg-gradient-to-br from-blue-500 to-blue-600 text-white">
                        <CardContent className="p-6">
                            <p className="text-blue-100 text-sm">Total Categories</p>
                            <p className="text-4xl font-bold mt-2">{service.subcategories.length}</p>
                        </CardContent>
                    </Card>
                    <Card className="bg-gradient-to-br from-green-500 to-green-600 text-white">
                        <CardContent className="p-6">
                            <p className="text-green-100 text-sm">Total Sub-Services</p>
                            <p className="text-4xl font-bold mt-2">
                                {service.subcategories.reduce((total, cat) => total + cat.subServices.length, 0)}
                            </p>
                        </CardContent>
                    </Card>
                    <Card className="bg-gradient-to-br from-purple-500 to-purple-600 text-white">
                        <CardContent className="p-6">
                            <p className="text-purple-100 text-sm">Priced Services</p>
                            <p className="text-4xl font-bold mt-2">
                                {service.subcategories.reduce((total, cat) =>
                                    total + cat.subServices.filter(s => s.price !== null).length, 0
                                )}
                            </p>
                        </CardContent>
                    </Card>
                </div>

                {/* Categories */}
                <div className="space-y-4">
                    <h2 className="text-2xl font-bold text-gray-900">Categories & Sub-Services</h2>

                    {service.subcategories.map((category) => (
                        <Card key={category.id} className="overflow-hidden border-2 hover:border-amber-300 transition-colors">
                            <CardContent className="p-0">
                                {/* Category Header */}
                                <div
                                    onClick={() => toggleCategory(category.id)}
                                    className="p-6 bg-gradient-to-r from-amber-50 to-yellow-50 cursor-pointer hover:from-amber-100 hover:to-yellow-100 transition-colors"
                                >
                                    <div className="flex items-start justify-between">
                                        <div className="flex-1">
                                            <h3 className="text-xl font-bold text-gray-900 mb-1">
                                                {category.name}
                                            </h3>
                                            <p className="text-gray-600 text-sm">{category.description}</p>
                                            <Badge variant="outline" className="mt-2">
                                                {category.subServices.length} sub-services
                                            </Badge>
                                        </div>
                                        {expandedCategories.includes(category.id) ? (
                                            <ChevronUp className="w-5 h-5 text-gray-600" />
                                        ) : (
                                            <ChevronDown className="w-5 h-5 text-gray-600" />
                                        )}
                                    </div>
                                </div>

                                {/* Sub-Services */}
                                {expandedCategories.includes(category.id) && (
                                    <div className="p-6 bg-white">
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                            {category.subServices.map((subService) => (
                                                <Card key={subService.id} className="border-amber-200">
                                                    <CardContent className="p-4">
                                                        <div className="flex items-start justify-between mb-2">
                                                            <h4 className="font-semibold text-gray-900">
                                                                {subService.name}
                                                            </h4>
                                                            {subService.addOn && (
                                                                <Badge className="bg-purple-100 text-purple-700 border-purple-200">
                                                                    Add-on
                                                                </Badge>
                                                            )}
                                                        </div>

                                                        {subService.description && (
                                                            <p className="text-xs text-gray-600 mb-3">
                                                                {subService.description}
                                                            </p>
                                                        )}

                                                        <div className="flex flex-wrap gap-2">
                                                            <Badge className="bg-green-50 text-green-700 border-green-200">
                                                                {formatPrice(subService.price)}
                                                            </Badge>
                                                            {subService.duration && (
                                                                <Badge className="bg-blue-50 text-blue-700 border-blue-200">
                                                                    {subService.duration}
                                                                </Badge>
                                                            )}
                                                        </div>
                                                    </CardContent>
                                                </Card>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </CardContent>
                        </Card>
                    ))}
                </div>
            </div>

            {/* Delete Confirmation Dialog */}
            <AlertDialog open={showDeleteDialog} onOpenChange={setShowDeleteDialog}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            <AlertCircle className="w-5 h-5 text-red-600" />
                            Delete Service?
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            Are you sure you want to delete &#34;{service.serviceName}&#34;? This action cannot be undone.
                            All {service.subcategories.length} categories and their sub-services will be permanently deleted.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            onClick={handleDelete}
                            disabled={deleting}
                            className="bg-red-600 hover:bg-red-700"
                        >
                            {deleting ? (
                                <>
                                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                    Deleting...
                                </>
                            ) : (
                                'Delete Service'
                            )}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export default AdminServiceDetailsPage;