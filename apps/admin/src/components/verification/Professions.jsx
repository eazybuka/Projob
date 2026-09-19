import { useGlobalContext } from "../../context/ContextExport";
import { useState } from "react";
import { TiDocumentText } from "react-icons/ti";
import { FiExternalLink, FiCalendar, FiCheckCircle, FiXCircle } from "react-icons/fi";

const Professions = () => {
    const {
        currentProviderWorkProof: data,
        handleUpdateCertificate
    } = useGlobalContext();

    const [selectedCert, setSelectedCert] = useState(null);

    // Filter data to get only field experts with certifications
    const certificationsData = data.filter(
        (item) => item?.certifications && item.certifications.length > 0
    );

    console.log('certification data', certificationsData);


    const handleApprove = async (certId, expertVerificationId) => {
        await handleUpdateCertificate(
            expertVerificationId,
            certId,
            'approved'
        );
    };

    const handleReject = async (certId, expertVerificationId) => {
        await handleUpdateCertificate(
            expertVerificationId,
            certId,
            'rejected',
            'Certificate rejected by admin'
        );
    };


    const formatDate = (dateString) => {
        return new Date(dateString).toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    };

    // Empty state
    if (certificationsData.length === 0) {
        return (
            <div className="flex flex-col items-center justify-center py-16 text-gray-500">
                <TiDocumentText size={64} className="mb-4 text-gray-300" />
                <h3 className="text-xl font-semibold mb-2">No Certifications Submitted</h3>
                <p className="text-sm">This provider hasn&#39;t submitted any professional certifications yet.</p>
            </div>
        );
    }

    return (
        <div className="mt-4 space-y-6">

            {certificationsData.map((expert) => (
                <div key={expert.id} className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
                    {/* Header Section */}
                    <div className="bg-gradient-to-r from-blue-50 to-indigo-50 p-6 border-b border-gray-200">
                        <div className="flex items-start justify-between">
                            <div className="flex-1">
                                <h3 className="text-xl font-semibold text-gray-900 mb-1">
                                    {expert.expertise.name}
                                </h3>
                                <p className="text-sm text-gray-600 mb-2">{expert.bio}</p>
                                <div className="flex items-center gap-4 text-sm text-gray-500">
                                    <span className="flex items-center gap-1">
                                        <FiCalendar className="w-4 h-4" />
                                        Submitted: {formatDate(new Date(expert.submittedAt.seconds * 1000).toISOString())}
                                    </span>
                                    <span className="font-medium">Education: {expert.education}</span>
                                </div>
                            </div>
                            <span className={`px-3 py-1 rounded-full text-xs font-medium ${
                                expert.status === 'approved'
                                    ? 'bg-green-100 text-green-700'
                                    : expert.status === 'rejected'
                                        ? 'bg-red-100 text-red-700'
                                        : 'bg-yellow-100 text-yellow-700'
                            }`}>
                                {expert.status.charAt(0).toUpperCase() + expert.status.slice(1)}
                            </span>
                        </div>
                    </div>

                    <div className="p-6">
                        {/* Specializations */}
                        <div className="mb-6">
                            <h4 className="text-sm font-semibold text-gray-700 mb-3">Specializations</h4>
                            <div className="space-y-3">
                                {expert.subcategories.map((category) => (
                                    <div key={category.id} className="bg-gray-50 rounded-lg p-4">
                                        <h5 className="font-medium text-gray-800 mb-2">{category.name}</h5>
                                        <ul className="space-y-1">
                                            {category.subServices.map((service) => (
                                                <li key={service.id} className="flex items-center text-sm text-gray-600">
                                                    <span className="w-1.5 h-1.5 bg-blue-500 rounded-full mr-2"></span>
                                                    {service.name}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                        </div>

                        {/* Certificates */}
                        <div>
                            <h4 className="text-sm font-semibold text-gray-700 mb-3">Certificate Documents</h4>
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                {expert.certifications?.map((cert) => (
                                    <div
                                        key={cert.id}
                                        className="bg-white border border-gray-200 rounded-lg overflow-hidden hover:shadow-md transition-shadow"
                                    >
                                        {/* Certificate Preview */}
                                        <div className="aspect-video bg-gray-100 relative group cursor-pointer">
                                            {cert.documentType.startsWith('image/') ? (
                                                <img
                                                    src={cert.documentUrl}
                                                    alt={cert.name}
                                                    className="w-full h-full object-cover"
                                                    onClick={() => setSelectedCert(cert)}
                                                />
                                            ) : (
                                                <div className="flex items-center justify-center h-full">
                                                    <TiDocumentText size={48} className="text-gray-400" />
                                                </div>
                                            )}
                                            <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-30 transition-all flex items-center justify-center">
                                                <button
                                                    onClick={() => window.open(cert.documentUrl, '_blank')}
                                                    className="opacity-0 group-hover:opacity-100 transition-opacity bg-white rounded-full p-2 shadow-lg"
                                                >
                                                    <FiExternalLink className="w-5 h-5 text-gray-700" />
                                                </button>
                                            </div>
                                        </div>

                                        {/* Certificate Info */}
                                        <div className="p-3">
                                            <h5 className="font-medium text-gray-800 mb-1 truncate">{cert.name}</h5>
                                            <p className="text-xs text-gray-500 mb-3">
                                                Valid until: {formatDate(cert.subscriptionDate)}
                                            </p>

                                            {/* Action Buttons */}
                                            <div className="flex gap-2">
                                                <button
                                                    onClick={() => handleApprove(cert.id, expert.id)}                                                    className="flex-1 bg-green-500 hover:bg-green-600 text-white text-xs font-medium py-2 px-3 rounded-md transition-colors flex items-center justify-center gap-1"
                                                >
                                                    <FiCheckCircle className="w-3 h-3" />
                                                    Approve
                                                </button>
                                                <button
                                                    onClick={() => handleReject(cert.id, expert.id)}
                                                    className="flex-1 bg-red-500 hover:bg-red-600 text-white text-xs font-medium py-2 px-3 rounded-md transition-colors flex items-center justify-center gap-1"
                                                >
                                                    <FiXCircle className="w-3 h-3" />
                                                    Reject
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            ))}

            {/* Image Preview Modal */}
            {selectedCert && (
                <div
                    className="fixed inset-0 bg-black bg-opacity-75 z-50 flex items-center justify-center p-4"
                    onClick={() => setSelectedCert(null)}
                >
                    <div className="max-w-4xl w-full bg-white rounded-lg overflow-hidden">
                        <div className="p-4 border-b border-gray-200 flex justify-between items-center">
                            <h3 className="font-semibold text-gray-800">{selectedCert.name}</h3>
                            <button
                                onClick={() => setSelectedCert(null)}
                                className="text-gray-500 hover:text-gray-700"
                            >
                                <FiXCircle className="w-6 h-6" />
                            </button>
                        </div>
                        <div className="p-4">
                            <img
                                src={selectedCert.documentUrl}
                                alt={selectedCert.name}
                                className="w-full h-auto"
                            />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default Professions;