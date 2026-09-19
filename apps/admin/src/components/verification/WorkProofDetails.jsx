import { useGlobalContext } from "../../context/ContextExport";
import WorkProofCard from "./WorkProofCard";
import {useEffect} from "react";

const WorkProofDetails = ({ userId }) => {
    const { currentProviderWorkProof: data , subscribeToWorkProof,
        unsubscribeFromWorkProof
    } = useGlobalContext()
    const workProofData = data

    useEffect(() => {

    }, []);(() => {
        if (userId) {
            subscribeToWorkProof(userId);
        }

        return () => {
            unsubscribeFromWorkProof();
        };
    }, [userId]);



    return (
        <div className="flex mt-8 items-start flex-col md:flex-row gap-6 pb-20">
            <div className="w-full border rounded-t-xl overflow-hidden">
                <div className="grid grid-cols-3 rounded-sm text-center w-full bg-[#F5F8FC] p-3 text-xs text-text_4">
                    <div className="text-left">Service / Category</div>
                    <div>Status</div>
                    <div>Action</div>
                </div>
                <div className="p-2">
                    {workProofData.length < 1 ? (
                        <div className="min-h-[30vh] flex items-center justify-center">
                            <p>No Data to Show</p>
                        </div>
                    ) : (
                        <>
                            {workProofData.map((item, itemIndex) => {
                                return (
                                    <div className="w-full mb-6" key={item.id || itemIndex}>
                                        {/* Main Service */}
                                        <div className="mb-3">
                                            <WorkProofCard
                                                doc={item}
                                                verificationDocId={item.id}
                                            />
                                        </div>

                                        {/* Subcategories */}
                                        {item.subcategories && item.subcategories.length > 0 && (
                                            <div className="ml-4 border-l-2 border-gray-200 pl-4">
                                                {item.subcategories.map((subcategory, subIndex) => (
                                                    <div key={subcategory.id || subIndex} className="mb-4">
                                                        {/* Subcategory Header */}
                                                        <h3 className="text-xs font-semibold text-text_3 mb-2">
                                                            {subcategory.name}
                                                        </h3>

                                                        {/* SubServices */}
                                                        {subcategory.subServices && subcategory.subServices.length > 0 && (
                                                            <div className="ml-4 space-y-2">
                                                                {subcategory.subServices.map((subService, serviceIndex) => (
                                                                    <div
                                                                        key={subService.id || serviceIndex}
                                                                        className="flex items-center gap-2 py-2 px-3 bg-gray-50 rounded-lg"
                                                                    >
                                                                        <div className="w-2 h-2 bg-primary_b_dark rounded-full"></div>
                                                                        <p className="text-xs text-text_3">
                                                                            {subService.name}
                                                                        </p>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        )}

                                        {/* Divider between items */}
                                        {itemIndex < workProofData.length - 1 && (
                                            <div className="border-b border-gray-200 my-4"></div>
                                        )}
                                    </div>
                                );
                            })}
                        </>
                    )}
                </div>
            </div>
        </div>
    );
};

export default WorkProofDetails;