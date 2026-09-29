import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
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





function AdminAddServicePage() {
    const navigate = useNavigate();
    const [submitting, setSubmitting] = useState(false);

    // Service fields
    const [serviceName, setServiceName] = useState('');
    const [description, setDescription] = useState('');
    const [image, setImage] = useState('');
    const [consultationRatePerHour, setConsultationRatePerHour] = useState('5000');
    const [subcategories, setSubcategories] = useState([]);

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
        const newSubService= {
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

        // Validation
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

        // Validate subcategories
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
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp()
            };

            await addDoc(collection(db, 'services-catalog'), serviceData);
            toast.success('Service created successfully!');
            navigate('/services');
        } catch (error) {
            console.error('Error creating service:', error);
            toast.error('Failed to create service');
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <div className="min-h-screen bg-gradient-to-br from-gray-50 to-gray-100 p-6">
            <div className="max-w-4xl mx-auto">
                <Button
                    onClick={() => navigate('/admin/services')}
                    variant="ghost"
                    className="mb-4"
                >
                    <ArrowLeft className="w-4 h-4 mr-2" />
                    Back
                </Button>

                <h1 className="text-3xl font-bold text-gray-900 mb-6">Add New Service</h1>

                <form onSubmit={handleSubmit} className="space-y-6">
                    {/* Basic Info */}
                    <Card>
                        <CardContent className="p-6">
                            <h2 className="text-xl font-bold mb-4">Basic Information</h2>

                            <div className="space-y-4">
                                <div>
                                    <Label>Service Name *</Label>
                                    <Input
                                        value={serviceName}
                                        onChange={(e) => setServiceName(e.target.value)}
                                        placeholder="e.g., Hairstyle"
                                        required
                                    />
                                </div>

                                <div>
                                    <Label>Description *</Label>
                                    <Textarea
                                        value={description}
                                        onChange={(e) => setDescription(e.target.value)}
                                        placeholder="Professional hairstyling services for all hair types"
                                        rows={3}
                                        required
                                    />
                                </div>

                                <div>
                                    <Label>Image URL (Optional)</Label>
                                    <Input
                                        value={image}
                                        onChange={(e) => setImage(e.target.value)}
                                        placeholder="https://example.com/image.jpg"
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

                    {/* Categories */}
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

                            {subcategories.length === 0 ? (
                                <div className="text-center py-8 text-gray-500">
                                    No categories added yet. Click &#34;Add Category&#34; to get started.
                                </div>
                            ) : (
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
                                                        placeholder="Category name (e.g., Weaves)"
                                                    />
                                                    <Textarea
                                                        value={category.description}
                                                        onChange={(e) => updateSubcategory(category.id, 'description', e.target.value)}
                                                        placeholder="Category description"
                                                        rows={2}
                                                    />
                                                </div>

                                                {/* Sub-Services */}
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
                                                                            placeholder="Duration (e.g., 2h 30min)"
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
                            )}
                        </CardContent>
                    </Card>

                    {/* Submit Button */}
                    <div className="flex gap-3">
                        <Button
                            type="button"
                            onClick={() => navigate('/admin/services')}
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
                                    Creating...
                                </>
                            ) : (
                                <>
                                    <Save className="w-4 h-4 mr-2" />
                                    Create Service
                                </>
                            )}
                        </Button>
                    </div>
                </form>
            </div>
        </div>
    );
}

export default AdminAddServicePage;