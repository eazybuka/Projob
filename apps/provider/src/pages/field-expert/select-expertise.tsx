import { useState, useEffect } from 'react';
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { useNavigate } from "react-router-dom";
import { Label } from "@/components/ui/label.tsx";
import { Card, CardContent } from "@/components/ui/card.tsx";
import { Badge } from "@/components/ui/badge.tsx";
import { collection, getDocs } from "firebase/firestore";
import { canApplyAsExpert } from "@easybuka/shared";
import { db } from "@/config/firebase";
import { useKycStatus } from "@/hooks/use-kyc-status";
import {
    Award,
    Sparkles,
    CheckCircle2,
    ArrowRight,
    HelpCircle,
    Briefcase,
    Layers,
    ShieldCheck,
    Clock,
} from "lucide-react";
import { VerificationStepper } from "@/components/verification/verification-stepper.tsx";
import { EXPERT_STEPS } from "@/components/verification/steps";

interface SubService {
    id: string;
    name: string;
}

interface Subcategory {
    id: string;
    name: string;
    subServices: SubService[];
}

/** A field from services-catalog (the same catalog services use). */
interface CatalogField {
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

export interface ExpertisePayload {
    serviceId: string;
    offersConsultation: boolean;
    categories: CategoryConfig[];
}

export default function SelectExpertisePage() {
    const navigate = useNavigate();
    const kyc = useKycStatus();

    // Any field in the catalog. Experts no longer need to be a verified service
    // provider in that field first (services are paused, and they're separate roles).
    const [fields, setFields] = useState<CatalogField[]>([]);
    const [catalogLoading, setCatalogLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        getDocs(collection(db, "services-catalog"))
            .then((snap) => {
                const list = snap.docs
                    .map((d) => {
                        const data = d.data();
                        return {
                            id: d.id,
                            name: data.serviceName || data.name || d.id,
                            subcategories: (data.subcategories || []) as Subcategory[],
                        };
                    })
                    .sort((a, b) => a.name.localeCompare(b.name));
                setFields(list);
            })
            .catch((err) => {
                console.error("Error loading services-catalog:", err);
                setError(err.message || "Could not load fields");
            })
            .finally(() => setCatalogLoading(false));
    }, []);

    const loading = catalogLoading || kyc.loading;

    const [selectedServiceId, setSelectedServiceId] = useState<string>('');
    const [offersConsultation, setOffersConsultation] = useState<boolean>(true);
    const [categoryConfigs, setCategoryConfigs] = useState<CategoryConfig[]>([]);

    const currentService: CatalogField | undefined = fields.find((s) => s.id === selectedServiceId);

    useEffect(() => {
        if (!currentService) {
            setCategoryConfigs([]);
            return;
        }

        const configs: CategoryConfig[] = (currentService.subcategories || []).map((cat) => ({
            id: cat.id,
            name: cat.name,
            offersConsultation: true,
            subServices: (cat.subServices || []).map((ss) => ({
                id: ss.id,
                name: ss.name,
                offersConsultation: true,
            })),
        }));

        setCategoryConfigs(configs);
        setOffersConsultation(true);
    }, [selectedServiceId]);

    const handleServiceChange = (serviceId: string) => {
        setSelectedServiceId(serviceId);
    };

    const handleCategoryConsultationToggle = (categoryId: string) => {
        setCategoryConfigs((prev) =>
            prev.map((c) => {
                if (c.id !== categoryId) return c;
                const newValue = !c.offersConsultation;
                return {
                    ...c,
                    offersConsultation: newValue,
                    subServices: c.subServices.map((ss) => ({
                        ...ss,
                        offersConsultation: newValue,
                    })),
                };
            })
        );
    };

    const handleSubServiceConsultationToggle = (categoryId: string, subServiceId: string) => {
        setCategoryConfigs((prev) =>
            prev.map((c) => {
                if (c.id !== categoryId) return c;
                return {
                    ...c,
                    subServices: c.subServices.map((ss) =>
                        ss.id === subServiceId
                            ? { ...ss, offersConsultation: !ss.offersConsultation }
                            : ss
                    ),
                };
            })
        );
    };

    const handleContinue = () => {
        if (!selectedServiceId) return;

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

    if (loading) {
        return (
            <div className="py-20 flex flex-col items-center justify-center">
                <div className="w-10 h-10 border-3 border-amber-400 border-t-transparent rounded-full animate-spin mb-3" />
                <p className="text-sm font-semibold text-slate-600">Loading fields of expertise...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="py-20 text-center">
                <p className="text-sm text-rose-600 font-semibold">Error loading fields: {error}</p>
            </div>
        );
    }

    // Identity is verified once, on the KYC page; experts need it submitted first.
    if (!canApplyAsExpert(kyc.kyc)) {
        return (
            <div className="py-4 pb-20 px-2.5 sm:px-4 md:px-6 max-w-2xl mx-auto">
                <Card className="rounded-3xl border-slate-200/90 shadow-2xs bg-white">
                    <CardContent className="p-6 sm:p-8 text-center space-y-4">
                        <div className="w-14 h-14 rounded-2xl mx-auto bg-amber-100 text-amber-700 flex items-center justify-center">
                            <ShieldCheck className="w-7 h-7" />
                        </div>
                        <div className="space-y-1.5">
                            <h1 className="text-xl font-black text-slate-950">Verify your identity first</h1>
                            <p className="text-sm text-slate-600">
                                {kyc.kyc === "rejected"
                                    ? "Your last identity check wasn't approved. Resubmit it, then come back to apply as a field expert."
                                    : "Field experts are verified people. Submit your ID, proof of address and photo once; it also gives your store the Verified badge."}
                            </p>
                        </div>
                        <Button
                            onClick={() => navigate(`/dashboard/verify?next=${encodeURIComponent("/field-experts/service-verification")}`)}
                            className="bg-[#FFDB58] hover:bg-amber-400 text-slate-950 font-bold rounded-xl"
                        >
                            Verify my identity <ArrowRight className="w-4 h-4" />
                        </Button>
                    </CardContent>
                </Card>
            </div>
        );
    }

    return (
        <div className="py-4 pb-20 px-2.5 sm:px-4 md:px-6 max-w-4xl mx-auto space-y-6">
            {/* Breadcrumb */}
            <Breadcrumb>
                <BreadcrumbList>
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/dashboard">Dashboard</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbLink href="/field-experts">Field Experts</BreadcrumbLink>
                    </BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem>
                        <BreadcrumbPage>Expert Verification</BreadcrumbPage>
                    </BreadcrumbItem>
                </BreadcrumbList>
            </Breadcrumb>

            {/* Stepper */}
            <VerificationStepper
                currentStep={1}
                title="Field Expert Certification"
                subtitle="Choose your field of expertise and set your 1-on-1 advisory preferences."
                steps={EXPERT_STEPS}
            />

            {kyc.kyc === "pending" && (
                <div className="flex items-start gap-3 p-4 rounded-2xl border border-amber-200 bg-amber-50 text-amber-900 text-xs">
                    <Clock className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
                    <p>Your identity check is still under review. You can apply now; your expert profile goes live once both are approved.</p>
                </div>
            )}

            {/* Step 1: Choose Field of Expertise */}
            <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white">
                <CardContent className="p-5 sm:p-7 space-y-4">
                    <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-2xl bg-amber-100 text-amber-900 flex items-center justify-center font-bold shrink-0">
                            <Briefcase className="w-5 h-5 text-amber-700" />
                        </div>
                        <div>
                            <h2 className="text-lg font-black text-slate-950">Primary Domain of Expertise</h2>
                            <p className="text-xs text-slate-500">
                                Which professional domain would you like to provide certified advisory in?
                            </p>
                        </div>
                    </div>

                    <div className="pt-2">
                        <Label className="text-xs font-bold text-slate-700 uppercase tracking-wider block mb-2">
                            Field of expertise *
                        </Label>

                        <Select value={selectedServiceId || undefined} onValueChange={handleServiceChange}>
                            <SelectTrigger className="w-full h-12 rounded-xl border-slate-200 focus:ring-amber-400 text-sm">
                                <SelectValue placeholder="Choose your field" />
                            </SelectTrigger>

                            <SelectContent className="rounded-xl shadow-lg border-slate-200">
                                <SelectGroup>
                                    {fields.length === 0 ? (
                                        <SelectItem value="-" disabled>
                                            No fields available yet
                                        </SelectItem>
                                    ) : (
                                        fields.map((item) => (
                                            <SelectItem key={item.id} value={item.id} className="cursor-pointer py-2.5">
                                                {item.name}
                                            </SelectItem>
                                        ))
                                    )}
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                    </div>
                </CardContent>
            </Card>

            {/* Step 2: Consultation Offerings & Scope */}
            {selectedServiceId && categoryConfigs.length > 0 && (
                <Card className="rounded-3xl border-slate-200/90 shadow-2xs overflow-hidden bg-white animate-in fade-in duration-300">
                    <CardContent className="p-5 sm:p-7 space-y-6">
                        {/* Master Consultation Switch */}
                        <div className="rounded-2xl p-5 bg-gradient-to-r from-amber-500/10 via-amber-400/5 to-white border border-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                            <div className="flex items-start gap-3.5">
                                <div className="w-10 h-10 rounded-2xl bg-amber-400 text-slate-950 flex items-center justify-center font-bold shrink-0 shadow-xs">
                                    <Sparkles className="w-5 h-5 text-slate-950" />
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="font-extrabold text-slate-950 text-base">
                                            Offer 1-on-1 Consultations
                                        </h3>
                                        <Badge className="bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                                            Client Bookable
                                        </Badge>
                                    </div>
                                    <p className="text-xs text-slate-600 mt-1 max-w-xl leading-relaxed">
                                        Allow clients to book audio, video, and in-person advisory sessions with you. You will configure your hourly consultation rate in the next step.
                                    </p>
                                </div>
                            </div>

                            <Switch
                                checked={offersConsultation}
                                onCheckedChange={setOffersConsultation}
                                className="data-[state=checked]:bg-amber-400"
                            />
                        </div>

                        {/* Breakdown */}
                        {offersConsultation && (
                            <div className="space-y-4">
                                <div className="flex items-center justify-between">
                                    <div>
                                        <h4 className="font-extrabold text-sm text-slate-900">
                                            Advisory Scope by Specialty
                                        </h4>
                                        <p className="text-xs text-slate-500">
                                            Toggle which sub-categories and topics you are willing to consult clients on.
                                        </p>
                                    </div>
                                    <Badge variant="outline" className="text-xs text-slate-600">
                                        {categoryConfigs.filter((c) => c.offersConsultation).length} Active
                                    </Badge>
                                </div>

                                <div className="grid grid-cols-1 gap-3.5">
                                    {categoryConfigs.map((category) => {
                                        const isCatActive = category.offersConsultation;
                                        return (
                                            <div
                                                key={category.id}
                                                className={`rounded-2xl border transition-all duration-200 overflow-hidden ${
                                                    isCatActive
                                                        ? 'border-amber-300 bg-amber-50/20 shadow-2xs'
                                                        : 'border-slate-200 bg-slate-50/50 opacity-80'
                                                }`}
                                            >
                                                <div className="flex items-center justify-between p-4 sm:p-5">
                                                    <div className="flex items-center gap-3">
                                                        <div
                                                            className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs ${
                                                                isCatActive
                                                                    ? 'bg-amber-400 text-slate-950'
                                                                    : 'bg-slate-200 text-slate-500'
                                                            }`}
                                                        >
                                                            <Layers className="w-4 h-4" />
                                                        </div>
                                                        <div>
                                                            <p className="font-bold text-sm text-slate-950">
                                                                {category.name}
                                                            </p>
                                                            <p className="text-xs text-slate-500">
                                                                {category.subServices.length} sub-specialt
                                                                {category.subServices.length === 1 ? 'y' : 'ies'}
                                                            </p>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-3">
                                                        <span
                                                            className={`text-xs font-bold ${
                                                                isCatActive ? 'text-amber-800' : 'text-slate-400'
                                                            }`}
                                                        >
                                                            {isCatActive ? 'Available' : 'Paused'}
                                                        </span>
                                                        <Switch
                                                            checked={isCatActive}
                                                            onCheckedChange={() =>
                                                                handleCategoryConsultationToggle(category.id)
                                                            }
                                                            className="data-[state=checked]:bg-amber-400"
                                                        />
                                                    </div>
                                                </div>

                                                {/* Sub-services pills */}
                                                {isCatActive && category.subServices.length > 0 && (
                                                    <div className="px-5 py-3 bg-white border-t border-amber-200/60 flex flex-wrap gap-2">
                                                        {category.subServices.map((ss) => {
                                                            const isSubActive = ss.offersConsultation;
                                                            return (
                                                                <button
                                                                    key={ss.id}
                                                                    type="button"
                                                                    onClick={() =>
                                                                        handleSubServiceConsultationToggle(
                                                                            category.id,
                                                                            ss.id
                                                                        )
                                                                    }
                                                                    className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all cursor-pointer border flex items-center gap-1.5 ${
                                                                        isSubActive
                                                                            ? 'bg-amber-100/80 border-amber-300 text-amber-950 shadow-2xs'
                                                                            : 'bg-slate-100 border-slate-200 text-slate-400'
                                                                    }`}
                                                                >
                                                                    <span>{ss.name}</span>
                                                                    <span
                                                                        className={`w-2 h-2 rounded-full ${
                                                                            isSubActive ? 'bg-amber-500' : 'bg-slate-300'
                                                                        }`}
                                                                    />
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </CardContent>
                </Card>
            )}

            {/* Action Bar */}
            <div className="flex items-center justify-between pt-2">
                <Button
                    variant="outline"
                    className="h-12 px-6 rounded-xl border-slate-200"
                    onClick={() => navigate(-1)}
                >
                    Back
                </Button>

                <Button
                    className="h-12 px-8 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 hover:from-amber-500 hover:to-yellow-500 text-slate-950 font-black text-sm shadow-md hover:shadow-lg transition-all cursor-pointer flex items-center gap-2 disabled:opacity-50"
                    onClick={handleContinue}
                    disabled={!selectedServiceId}
                >
                    <span>Proceed to Credentials & KYC</span>
                    <ArrowRight className="w-4 h-4" />
                </Button>
            </div>
        </div>
    );
}