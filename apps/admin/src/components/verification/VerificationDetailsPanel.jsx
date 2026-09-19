
import { useParams } from "react-router-dom";

import { useEffect, useState } from "react";
import Document from "./Document";
import WorkProofDetails from "./WorkProofDetails";
import Professions from "./Professions";
import { useGlobalContext } from "../../context/ContextExport";
import Loader from "../common/Loader";


const VerificationDetailsPanel = () => {
    const { userId } = useParams()
    const { isGettingCurrentProvider, getProviderDoc, subscribeToWorkProof,
        unsubscribeFromWorkProof, isGettingCurrentProviderWorkProof, isGettingUserCert, getProviderCertificate } = useGlobalContext()

    useEffect(() => {
        getProviderDoc("" ,userId)
        subscribeToWorkProof(userId)
        getProviderCertificate("" , userId)
        return () => {
            unsubscribeFromWorkProof();
        };
    }, [userId]);

    // console.log("currentProvider", currentProvider)




    const [activeTab, setActiveTab] = useState(1);
    const verifyTab = [
        { id: 1, title: "Documents", value: 1 },
        { id: 4, title: "Work Proof", value: 2 },
        { id: 5, title: "Cerfitied Professions", value: 3 },
    ];

    return (
        <div>

            <div className="mt-5 bg-white ">
                {verifyTab?.map(({ id, value, title }) => {
                    return (
                        <button
                            key={id}
                            className={` py-2 px-3 w-full sm:max-w-[190px] text-sm border-b-[3px]   focus:outline-none capitalize ${activeTab === value
                                ? "text-orange font-semibold border-b-orange "
                                : "text-text_4 border-b-transparent"
                                }`}
                            onClick={() => setActiveTab(value)}
                        >
                            {title}
                        </button>
                    );
                })}
            </div>
            {activeTab === 1 && (
                <div className="mt-5  py-5 px-3 md:px-6  ">
                    <h3 className="text-[#393F4D] text-lg md:text-2xl font-semibold">
                        Provider Documents
                    </h3>

                    {isGettingCurrentProvider ?

                        <div className=" h-[40vh] flex_center" >
                            <Loader />
                        </div>
                        :

                        <Document activeTab={activeTab} />}
                </div>
            )}
            {activeTab === 2 && (
                <div className="mt-5  py-5 px-3 md:px-6  ">
                    <h3 className="text-[#393F4D] text-lg md:text-2xl font-semibold">
                        Work Proof
                    </h3>
                    {isGettingCurrentProviderWorkProof ?

                        <div className=" h-[40vh] flex_center" >
                            <Loader />
                        </div>
                        :

                        <WorkProofDetails activeTab={activeTab} userId={userId}  />
                    }
                </div>
            )}{" "}
            {activeTab === 3 && (
                <div className="mt-5  py-5 px-3 md:px-6  ">
                    <h3 className="text-[#393F4D] text-lg md:text-2xl font-semibold">
                        Cerfitied Professions
                    </h3>
                    {isGettingUserCert ?

                        <div className=" h-[40vh] flex_center" >
                            <Loader />
                        </div>
                        :

                        <Professions activeTab={activeTab} />
                    }
                </div>
            )}
        </div>
    );
};

export default VerificationDetailsPanel;
