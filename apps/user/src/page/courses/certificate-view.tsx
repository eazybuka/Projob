import { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { getCertificateById, getUserCourseEnrollment } from "@/services/courseService";
import { useAuth } from "@/context/auth-context";
import type { CertificateDocument } from "@easybuka/shared";
import { Button } from "@/components/ui/button";
import {
    Award,
    Printer,
    CheckCircle2,
    ShieldCheck,
    ArrowLeft,
    Copy,
} from "lucide-react";
import { toast } from "sonner";
import { BrandLoader } from "@/components/auth/BrandLoader";

function CertificateViewPage() {
    const { id } = useParams<{ id: string }>(); // can be courseId or certificateId
    const navigate = useNavigate();
    const { user } = useAuth();

    const [certificate, setCertificate] = useState<CertificateDocument | null>(null);
    const [loading, setLoading] = useState(true);
    const [pendingIssuance, setPendingIssuance] = useState(false);

    useEffect(() => {
        if (!id) return;
        loadCertificate(id);
    }, [id, user?.uid]);

    const loadCertificate = async (paramId: string) => {
        try {
            setLoading(true);

            // 1. If paramId starts with "EB-CERT", it is a certificateId
            if (paramId.startsWith("EB-CERT")) {
                const cert = await getCertificateById(paramId);
                setCertificate(cert);
            } else if (user?.uid) {
                // Otherwise it's a courseId, find the user's enrollment
                const enrollment = await getUserCourseEnrollment(user.uid, paramId);
                if (enrollment?.certificateId) {
                    const cert = await getCertificateById(enrollment.certificateId);
                    setCertificate(cert);
                } else if (enrollment?.passed) {
                    // Passed but the backend hasn't attached a certificateId yet
                    // (shouldn't normally happen since submitCourseExam/
                    // gradeStudentCourseExam mint the certificate synchronously
                    // on a pass). Never fabricate a certificate client-side —
                    // show an honest pending state instead.
                    setPendingIssuance(true);
                }
            }
        } catch (error) {
            console.error("Error loading certificate:", error);
            toast.error("Failed to load certificate");
        } finally {
            setLoading(false);
        }
    };

    const handlePrint = () => {
        window.print();
    };

    const handleCopyLink = () => {
        const verifyUrl = `${window.location.origin}/verify-certificate/${certificate?.id || id}`;
        navigator.clipboard.writeText(verifyUrl);
        toast.success("Verification link copied to clipboard!");
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[70vh]">
                <BrandLoader size="md" message="Verifying and rendering certificate..." />
            </div>
        );
    }

    if (pendingIssuance) {
        return (
            <div className="text-center py-24 max-w-md mx-auto px-4">
                <Award className="w-12 h-12 text-amber-400 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-gray-800">Certificate Is Being Issued</h3>
                <p className="text-gray-500 text-sm mt-1">
                    You passed the exam and your official credential is being generated. This usually only takes a
                    moment — please check back shortly, or contact support if it doesn't appear.
                </p>
                <Button className="mt-6 bg-[#FFDB58] text-gray-950 font-bold" onClick={() => navigate(-1)}>
                    Go Back
                </Button>
            </div>
        );
    }

    if (!certificate) {
        return (
            <div className="text-center py-24 max-w-md mx-auto px-4">
                <Award className="w-12 h-12 text-gray-300 mx-auto mb-3" />
                <h3 className="text-lg font-bold text-gray-800">Certificate Not Found</h3>
                <p className="text-gray-500 text-sm mt-1">
                    You must achieve a passing grade on the certification exam to unlock this official credential.
                </p>
                <Button className="mt-6 bg-[#FFDB58] text-gray-950 font-bold" onClick={() => navigate("/courses")}>
                    Back to Courses
                </Button>
            </div>
        );
    }

    const formattedDate = certificate.issueDate
        ? new Date(
              typeof certificate.issueDate.toDate === "function"
                  ? certificate.issueDate.toDate()
                  : certificate.issueDate
          ).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
        : new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });

    return (
        <div className="min-h-screen bg-slate-100 py-8 px-4 print:bg-white print:p-0">
            <div className="max-w-4xl mx-auto space-y-6">
                {/* Actions Topbar (hidden on print) */}
                <div className="flex flex-wrap items-center justify-between gap-4 bg-white p-4 rounded-2xl shadow-sm border border-gray-200 print:hidden">
                    <Button
                        variant="ghost"
                        size="sm"
                        className="text-gray-600 hover:text-gray-900"
                        onClick={() => navigate(-1)}
                    >
                        <ArrowLeft className="w-4 h-4 mr-1.5" />
                        Back
                    </Button>

                    <div className="flex items-center gap-2.5">
                        <Button
                            variant="outline"
                            size="sm"
                            className="border-gray-200 text-gray-700 hover:bg-gray-50"
                            onClick={handleCopyLink}
                        >
                            <Copy className="w-4 h-4 mr-1.5" />
                            Copy Link
                        </Button>
                        <Button
                            size="sm"
                            className="bg-[#FFDB58] hover:bg-yellow-400 text-gray-950 font-bold shadow-sm"
                            onClick={handlePrint}
                        >
                            <Printer className="w-4 h-4 mr-1.5" />
                            Print / Save PDF
                        </Button>
                    </div>
                </div>

                {/* ============================================================================ */}
                {/* OFFICIAL ACCREDITED CERTIFICATE CANVAS */}
                {/* ============================================================================ */}
                <div
                    id="certificate-canvas"
                    className="relative bg-white text-slate-900 rounded-2xl shadow-2xl p-8 sm:p-14 border-[14px] border-[#D4AF37] print:border-[10px] print:shadow-none print:rounded-none overflow-hidden"
                >
                    {/* Inner Classic Thin Inset Border */}
                    <div className="absolute inset-4 border border-[#B8860B]/40 pointer-events-none rounded-lg" />
                    <div className="absolute inset-5 border-2 border-[#D4AF37]/30 pointer-events-none rounded-md" />

                    {/* Corner Ornaments */}
                    <div className="absolute top-7 left-7 text-[#B8860B] font-serif text-2xl select-none opacity-40">✦</div>
                    <div className="absolute top-7 right-7 text-[#B8860B] font-serif text-2xl select-none opacity-40">✦</div>
                    <div className="absolute bottom-7 left-7 text-[#B8860B] font-serif text-2xl select-none opacity-40">✦</div>
                    <div className="absolute bottom-7 right-7 text-[#B8860B] font-serif text-2xl select-none opacity-40">✦</div>

                    {/* Main Content */}
                    <div className="relative z-10 text-center space-y-7 py-4">
                        {/* Certificate Header */}
                        <div className="space-y-1">
                            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-amber-50 text-amber-800 text-[11px] font-bold tracking-widest uppercase mb-2 border border-amber-200">
                                <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                                Official Verifiable Credential
                            </div>
                            <h1 className="text-3xl sm:text-4xl font-serif tracking-wide font-extrabold text-slate-900 uppercase">
                                Certificate of Completion
                            </h1>
                            <p className="text-xs font-mono uppercase tracking-widest text-[#B8860B]">
                                EazyBuka Professional Academy
                            </p>
                        </div>

                        {/* Recipient Statement */}
                        <div className="space-y-3 pt-2">
                            <p className="text-xs uppercase tracking-widest text-slate-500 font-medium">
                                This is proudly awarded to
                            </p>
                            <h2 className="text-3xl sm:text-5xl font-serif font-bold text-[#996515] tracking-tight border-b-2 border-[#FFDB58] pb-3 max-w-xl mx-auto">
                                {certificate.studentName}
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-600 max-w-xl mx-auto pt-2 leading-relaxed">
                                for successfully completing all coursework, interactive mid-video checkpoints, and achieving
                                a passing grade of <span className="font-bold text-slate-900">{certificate.finalGrade}%</span> in
                                the professional masterclass:
                            </p>
                        </div>

                        {/* Course Name */}
                        <div className="py-2">
                            <h3 className="text-xl sm:text-2xl font-serif font-extrabold text-slate-900">
                                {certificate.courseTitle}
                            </h3>
                        </div>

                        {/* Signatures & Seal Footer */}
                        <div className="pt-8 border-t border-slate-200/80 grid grid-cols-3 gap-4 items-end">
                            {/* Date & Issue */}
                            <div className="text-left space-y-1 text-xs">
                                <p className="font-bold text-slate-900">{formattedDate}</p>
                                <p className="text-slate-500 text-[11px]">Date of Issuance</p>
                            </div>

                            {/* Gold Official Seal Emblem */}
                            <div className="flex flex-col items-center justify-center">
                                <div className="w-20 h-20 rounded-full bg-gradient-to-tr from-[#D4AF37] via-[#FFDB58] to-[#FFF4D6] shadow-md border-2 border-[#B8860B] flex items-center justify-center p-1">
                                    <div className="w-full h-full rounded-full border border-dashed border-[#996515] flex flex-col items-center justify-center text-center p-1">
                                        <Award className="w-7 h-7 text-[#8B6508]" />
                                        <span className="text-[7px] font-extrabold tracking-widest text-[#8B6508] uppercase mt-0.5">
                                            VERIFIED
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Instructor Signature */}
                            <div className="text-right space-y-1 text-xs">
                                <p className="font-serif italic font-bold text-base text-slate-800">
                                    {certificate.providerName || "Verified Expert"}
                                </p>
                                <div className="h-px bg-slate-300 w-32 ml-auto" />
                                <p className="text-slate-500 text-[11px]">Lead Instructor & Assessor</p>
                            </div>
                        </div>

                        {/* Unique Verification Serial */}
                        <div className="pt-6 text-center border-t border-dashed border-slate-200 flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-500">
                            <span>Credential ID: <strong className="font-mono text-slate-800">{certificate.id}</strong></span>
                            <span className="flex items-center gap-1 text-emerald-600 font-semibold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> Authenticity Verified on EazyBuka
                            </span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

export default CertificateViewPage;
