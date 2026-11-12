import React, { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useGlobalContext } from "../../context/ContextExport";
import Document from "./Document";
import WorkProofDetails from "./WorkProofDetails";
import Professions from "./Professions";
import {
    FileText,
    Video,
    Award,
    ShieldCheck,
    CheckCircle2,
    Clock,
    AlertCircle,
} from "lucide-react";

const VerificationDetailsPanel = ({ userId: propUserId, providerProfile, activeDossier }) => {
    const routeParams = useParams();
    const userId = propUserId || routeParams.userId;

    const {
        isGettingCurrentProvider,
        getProviderDoc,
        subscribeToWorkProof,
        unsubscribeFromWorkProof,
        currentProviderWorkProof,
        isGettingCurrentProviderWorkProof,
        getProviderCertificate,
    } = useGlobalContext();

    const [activeTab, setActiveTab] = useState(1);

    useEffect(() => {
        if (userId) {
            subscribeToWorkProof(userId);
        }
        return () => {
            if (unsubscribeFromWorkProof) {
                unsubscribeFromWorkProof();
            }
        };
    }, [userId]);

    // The application chosen on the details page; fall back to the first one.
    const submission = activeDossier || (currentProviderWorkProof && currentProviderWorkProof[0]) || null;
    const isExpert = submission?.type === "expert";

    // Dynamic counts
    const docs = submission?.documents || {};
    const totalDocs =
        (docs.governmentId ? 1 : 0) +
        (docs.passport ? 1 : 0) +
        (docs.utilityBill || docs.proofOfAddress ? 1 : 0);

    const hasVideo = Boolean(submission?.videoUrl);
    const totalCerts = (submission?.certifications || []).length;

    const tabs = [
        {
            id: 1,
            title: "Identity & Legal Documents",
            shortTitle: "Documents",
            icon: FileText,
            badge: totalDocs > 0 ? `${totalDocs} docs` : "None",
            badgeColor: totalDocs > 0 ? "bg-blue-100 text-blue-800" : "bg-gray-100 text-gray-500",
        },
        {
            id: 2,
            title: "Work Proof Video",
            shortTitle: "Work Proof",
            icon: Video,
            badge: hasVideo ? (submission?.videoStatus === "approved" ? "Approved" : "Uploaded") : "None",
            badgeColor: hasVideo
                ? submission?.videoStatus === "approved"
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-amber-100 text-amber-800"
                : "bg-gray-100 text-gray-500",
        },
        {
            id: 3,
            title: "Certified Professions & Licenses",
            shortTitle: "Accreditations",
            icon: Award,
            badge: isExpert ? `${totalCerts} certs` : "General Provider",
            badgeColor: isExpert ? "bg-purple-100 text-purple-800" : "bg-gray-100 text-gray-500",
        },
    ];

    const isLoading = isGettingCurrentProviderWorkProof && (!currentProviderWorkProof || currentProviderWorkProof.length === 0);

    return (
        <div className="space-y-6">
            {/* Segmented Tab Navigation Header */}
            <div className="bg-white rounded-2xl border border-gray-200/80 p-2 shadow-xs">
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
                    {tabs.map((tab) => {
                        const Icon = tab.icon;
                        const active = activeTab === tab.id;

                        return (
                            <button
                                key={tab.id}
                                onClick={() => setActiveTab(tab.id)}
                                className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl text-xs font-bold shrink-0 transition-all ${
                                    active
                                        ? "bg-primary_b text-white shadow-xs"
                                        : "text-gray-600 hover:bg-gray-100 hover:text-gray-900"
                                }`}
                            >
                                <Icon className={`w-4 h-4 ${active ? "text-white" : "text-gray-400"}`} />
                                <span className="hidden sm:inline">{tab.title}</span>
                                <span className="sm:hidden">{tab.shortTitle}</span>
                                <span
                                    className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                        active ? "bg-white/20 text-white" : tab.badgeColor
                                    }`}
                                >
                                    {tab.badge}
                                </span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Tab Body */}
            {isLoading ? (
                <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                    <div className="w-10 h-10 border-3 border-primary_b border-t-transparent rounded-full animate-spin mx-auto mb-4" />
                    <p className="text-sm font-semibold text-gray-700">Loading applicant dossier...</p>
                    <p className="text-xs text-gray-400 mt-1">Retrieving verified documents and media</p>
                </div>
            ) : (
                <div>
                    <div className={activeTab === 1 ? "block" : "hidden"}>
                        <Document dossier={submission} />
                    </div>
                    <div className={activeTab === 2 ? "block" : "hidden"}>
                        <WorkProofDetails userId={userId} />
                    </div>
                    <div className={activeTab === 3 ? "block" : "hidden"}>
                        <Professions dossier={submission} />
                    </div>
                </div>
            )}
        </div>
    );
};

export default VerificationDetailsPanel;
