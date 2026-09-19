import { format, isValid } from "date-fns";
import { convertTimestamp } from "../../lib/func";

const DocumentCard = ({
                          doc,
                          userData, // This is the full submission object
                          setPreviewData,
                          setPreviewType,
                          type,
                          setPreviewIndex,
                          index,
                          setSelectedSubmissionId,
                          submissionId
                      }) => {
    console.log('doc for document:', doc);
    console.log('userData (full submission):', userData);

    return (
        <button className="grid grid-cols-4 w-full items-center gap-4">
            <div className="flex items-center gap-2 py-3 px-3">
                <img
                    src={doc?.url || "/file.png"}
                    alt="user"
                    className="w-9 h-9 rounded-lg object-cover shadow"
                />
                <div className="text-left">
                    <p className="text-xs">{doc?.type || "Document"}</p>
                    <p className="text-text_3 text-[10px]">
                        {isValid((convertTimestamp(doc?.dateSubmitted))) && format((convertTimestamp(doc?.dateSubmitted)), "do MMMM, yyyy")}
                    </p>
                </div>
            </div>

            <div className="text-xs text-center">
                <p className="text-xs">{doc?.expiryDate || doc?.issueDate || "No date"}</p>
            </div>

            <div className="text-xs text-center">
                {doc?.status === "approved" && (
                    <span className="text-green_1">Approved</span>
                )}
                {doc?.status === "pending" && (
                    <span className="text-yellow_1">Pending</span>
                )}
                {doc?.status === "rejected" && (
                    <span className="text-red_1">Declined</span>
                )}
            </div>

            <div className="text-center">
                <button
                    className="text-xs border px-2 text-primary_b_dark py-2 rounded-lg border-primary_b_dark"
                    onClick={() => {
                        // Pass the full submission (userData) so PreviewTab can access all document types
                        setPreviewData(userData);
                        setPreviewType(type);
                        setPreviewIndex(index);
                        // Pass the submission ID for updates
                        if (setSelectedSubmissionId) {
                            setSelectedSubmissionId(submissionId);
                        }
                    }}
                >
                    Preview
                </button>
            </div>
        </button>
    );
};

export default DocumentCard;