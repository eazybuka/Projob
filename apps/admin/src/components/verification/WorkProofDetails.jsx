import React, { useEffect } from "react";
import { useGlobalContext } from "../../context/ContextExport";
import WorkProofCard from "./WorkProofCard";
import { Video, AlertCircle } from "lucide-react";

const WorkProofDetails = ({ userId }) => {
    const { currentProviderWorkProof: data } = useGlobalContext();

    const workProofData = data || [];

    if (workProofData.length === 0) {
        return (
            <div className="bg-white rounded-2xl border border-gray-200/80 p-12 text-center shadow-xs">
                <div className="w-14 h-14 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center mx-auto mb-3">
                    <Video className="w-7 h-7" />
                </div>
                <h4 className="text-base font-bold text-gray-900">
                    No Work Proof Video Submitted
                </h4>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                    This applicant has not uploaded a practical skill demonstration or business operation video yet.
                </p>
            </div>
        );
    }

    return (
        <div className="space-y-6">
            {workProofData.map((item, itemIndex) => (
                <WorkProofCard
                    key={item.id || itemIndex}
                    doc={item}
                    verificationDocId={item.id}
                />
            ))}
        </div>
    );
};

export default WorkProofDetails;