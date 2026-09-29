import { useState, useEffect } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { doc, getDoc, updateDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '@/config/firebase';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
    Loader2,
    ArrowLeft,
    Plus,
    Trash2,
    Save
} from 'lucide-react';
import { toast } from 'sonner';





function AdminEditServicePage() {
    const { id } = useParams();
    const navigate = useNavigate();
    const [loading, setLoading] = useState(true);
    const [submitting, setSubmitting] = useState(false);

    const [serviceName, setServiceName] = useState('');
    const [description, setDescription] = useState('');
    const [image, setImage] = useState('');
    const [consultationRatePerHour, setConsultationRatePerHour] = useState('5000');
    const [subcategories, setSubcategories] = useState([]);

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
                const data = docSnap.data();
                setServiceName(data.serviceName || '');
                setDescription(data.description || '');
                setImage(data.image || '');
                setConsultationRatePerHour(String(data.consultationRatePerHour || 5000));
                setSubcategories(data.subcategories || []);
            } else {
                toast.error('Service not found');
                navigate('/services');
            }
        } catch (error) {
            console.error('Error fetching service:', error);
            toast.error('Failed to load service');
        } finally {
            setLoading(false);
        }
    };

    const generateId = (prefix) => {
        return `${prefix}-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
    };

    const addSubcategory = () => {
        const newCategory = {
            id: generateId('cat'),
            name: '',
            description: '',
            subServices: []
        };
        setSubcategories([...subcategories, newCategory]);
    };

    const removeSubcategory = (categoryId) => {
        setSubcategories(subcategories.filter(cat => cat.id !== categoryId));
    };

    const updateSubcategory = (categoryId, field, value) => {
        setSubcategories(subcategories.map(cat =>
            cat.id === categoryId ? { ...cat, [field]: value } : cat
        ));
    };

    const addSubService = (categoryId) => {
        const newSubService = {
            id: generateId('sub'),
            name: '',
            description: '',
            price: null,
            currency: 'NGN',
            duration: '',
            addOn: false
        };

        setSubcategories(subcategories.map(cat =>
            cat.id === categoryId
                ? { ...cat, subServices: [...cat.subServices, newSubService] }
                : cat
        ));
    };

    const removeSubService = (categoryId, subServiceId) => {
        setSubcategories(subcategories.map(cat =>
            cat.id === categoryId
                ? { ...cat, subServices: cat.subServices.filter(sub => sub.id !== subServiceId) }
                : cat
        ));
    };

    const updateSubService = (
        categoryId,
        subServiceId,
        field,
        value
) => {
        setSubcategories(subcategories.map(cat =>
            cat.id === categoryId
                ? {
                    ...cat,
                    subServices: cat.subServices.map(sub =>
                        sub.id === subServiceId ? { ...sub, [field]: value } : sub
                    )
                }
                : cat
        ));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!serviceName.trim()) {
            toast.error('Please enter a service name');
            return;
        }

        if (!description.trim()) {
            toast.error('Please enter a description');
            return;
        }

        if (subcategories.length === 0) {
            toast.error('Please add at least one category');
            return;
        }

        for (const cat of subcategories) {
            if (!cat.name.trim()) {
                toast.error('All categories must have a name');
                return;
            }
            if (cat.subServices.length === 0) {
                toast.error(`Category "${cat.name}" must have at least one sub-service`);
                return;
            }
            for (const sub of cat.subServices) {
                if (!sub.name.trim()) {
                    toast.error(`All sub-services in "${cat.name}" must have a name`);
                    return;
                }
            }
        }

        setSubmitting(true);

        try {
            const serviceData = {
                serviceName,
                description,
                image: image || null,
                consultationRatePerHour: Number(consultationRatePerHour) || 5000,
                subcategories: subcategories.map(cat => ({
                    id: cat.id,
                    name: cat.name,
                    description: cat.description,
                    subServices: cat.subServices.map(sub => ({
                        id: sub.id,
                        name: sub.name,
                        description: sub.description || null,
                        price: sub.price,
                        currency: sub.currency,
                        duration: sub.duration || null,
                        addOn: sub.addOn
                    }))
                })),
                updatedAt: serverTimestamp()
            };

            await updateDoc(doc(db, 'services-catalog', id), serviceData);
            toast.success('Service updated successfully!');
            navigate(`/services/${id}`);
        } catch (error) {
            console.error('Error updating service:', error);
            toast.error('Failed to update service');
        } finally {
            setSubmitting(false);
        }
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
            <div className="max-w-4xl mx-auto">
                <Button
                    onClick={() => navigate(`/services/${id}`)}
                    variant="ghost"
                    className="mb-4"
                >
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    Back
                </Button>

                <h1 className="text-3xl font-bold text-gray-900 mb-6">Edit Service</h1>

                <form onSubmit={handleSubmit} className="space-y-6">
                    <Card>
                        <CardContent className="p-6">
                            <h2 className="text-xl font-bold mb-4">Basic Information</h2>

                            <div className="space-y-4">
                                <div>
                                    <Label>Service Name *</Label>
                                    <Input
                                        value={serviceName}
                                        onChange={(e) => setServiceName(e.target.value)}
                                        required
                                    />
                                </div>

                                <div>
                                    <Label>Description *</Label>
                                    <Textarea
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                        rows={3}
                                        required
                                    />
                                </div>

                                <div>
                                    <Label>Image URL (Optional)</Label>
                                    <Input
                                        value={image}
                                        onChange={(e) => setImage(e.target.value)}
                                        type="url"
                                    />
                                </div>

                                <div>
                                    <Label>Field Expert Consultation Hourly Rate (₦/hr)</Label>
                                    <Input
                                        value={consultationRatePerHour}
                                        onChange={(e) => setConsultationRatePerHour(e.target.value)}
                                        placeholder="5000"
                                        type="number"
                                        min="0"
                                    />
                                    <p className="text-xs text-gray-500 mt-1">
                                        Base hourly rate charged when clients book expert advisory sessions in this field category.
                                    </p>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card>
                        <CardContent className="p-6">
                            <div className="flex items-center justify-between mb-4">
                                <h2 className="text-xl font-bold">Categories</h2>
                                <Button
                                    type="button"
                                    onClick={addSubcategory}
                                    className="bg-green-600 hover:bg-green-700"
                                >
                                    <Plus className="w-4 h-4 mr-2" />
                                    Add Category
                                </Button>
                            </div>

                            <div className="space-y-4">
                                {subcategories.map((category, catIndex) => (
                                    <Card key={category.id} className="border-2 border-amber-200">
                                        <CardContent className="p-4">
                                            <div className="flex items-start justify-between mb-4">
                                                <h3 className="font-bold text-lg">Category {catIndex + 1}</h3>
                                                <Button
                                                    type="button"
                                                    onClick={() => removeSubcategory(category.id)}
                                                    variant="ghost"
                                                    size="sm"
                                                    className="text-red-600 hover:text-red-700 hover:bg-red-50"
                                                >
                                                    <Trash2 className="w-4 h-4" />
                                                </Button>
                                            </div>

                                            <div className="space-y-3 mb-4">
                                                <Input
                                                    value={category.name}
                                                    onChange={(e) => updateSubcategory(category.id, 'name', e.target.value)}
                                                    placeholder="Category name"
                                                />
                                                <Textarea
                                                    value={category.description}
                                                    onChange={(e) => updateSubcategory(category.id, 'description', e.target.value)}
                                                    placeholder="Category description"
                                                    rows={2}
                                                />
                                            </div>

                                            <div className="mt-4">
                                                <div className="flex items-center justify-between mb-2">
                                                    <Label className="text-sm font-semibold">Sub-Services</Label>
                                                    <Button
                                                        type="button"
                                                        onClick={() => addSubService(category.id)}
                                                        size="sm"
                                                        className="bg-blue-600 hover:bg-blue-700"
                                                    >
                                                        <Plus className="w-3 h-3 mr-1" />
                                                        Add Sub-Service
                                                    </Button>
                                                </div>

                                                <div className="space-y-2">
                                                    {category.subServices.map((subService) => (
                                                        <div key={subService.id} className="border border-gray-200 rounded-lg p-3 bg-gray-50">
                                                            <div className="flex items-start gap-2">
                                                                <div className="flex-1 grid grid-cols-2 gap-2">
                                                                    <Input
                                                                        value={subService.name}
                                                                        onChange={(e) => updateSubService(category.id, subService.id, 'name', e.target.value)}
                                                                        placeholder="Sub-service name"
                                                                        size="sm"
                                                                    />
                                                                    <Input
                                                                        value={subService.description}
                                                                        onChange={(e) => updateSubService(category.id, subService.id, 'description', e.target.value)}
                                                                        placeholder="Description (optional)"
                                                                        size="sm"
                                                                    />
                                                                    <Input
                                                                        type="number"
                                                                        value={subService.price || ''}
                                                                        onChange={(e) => updateSubService(category.id, subService.id, 'price', e.target.value ? parseFloat(e.target.value) : null)}
                                                                        placeholder="Price (optional)"
                                                                        size="sm"
                                                                    />
                                                                    <Input
                                                                        value={subService.duration}
                                                                        onChange={(e) => updateSubService(category.id, subService.id, 'duration', e.target.value)}
                                                                        placeholder="Duration"
                                                                        size="sm"
                                                                    />
                                                                </div>
                                                                <Button
                                                                    type="button"
                                                                    onClick={() => removeSubService(category.id, subService.id)}
                                                                    variant="ghost"
                                                                    size="sm"
                                                                    className="text-red-600"
                                                                >
                                                                    <Trash2 className="w-4 h-4" />
                                                                </Button>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        </CardContent>
                                    </Card>
                                ))}
                            </div>
                        </CardContent>
                    </Card>

                    <div className="flex gap-3">
                        <Button
                            type="button"
                            onClick={() => navigate(`/services/${id}`)}
                            variant="outline"
                            className="flex-1"
                            disabled={submitting}
                        >
                            Cancel
                        </Button>
                        <Button
                            type="submit"
                            className="flex-1 bg-gradient-to-r from-[#FFDB58] to-[#FFD700] hover:from-[#FFD700] hover:to-[#FFDB58] text-gray-900 font-semibold"
                            disabled={submitting}
                        >
                            {submitting ? (
                                <>
                                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                    Saving...
                                </>
                            ) : (
                                <>
                                    <Save className="w-4 h-4 mr-2" />
                                    Save Changes
                                </>
                            )}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default AdminEditServicePage;