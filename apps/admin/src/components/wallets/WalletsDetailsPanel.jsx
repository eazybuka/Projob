import { useEffect, useState } from "react";
import BoxDetails from "./BoxDetails";
import TransactionDetailsTable from "./TransactionDetailsTable";
import WithdrawalDetailsTable from "./WithdrawalDetailsTable";
import { useGlobalContext } from "../../context/ContextExport";
import { useParams } from "react-router-dom";
import Loader from "../common/Loader";
// import { getWithdrawalFunc } from "../../lib/services";

const WalletsDetailsPanel = () => {
    const { userId } = useParams()
    const {
        getProviderWallet,
        providerWallet: data,
        isGettingProviderWallet,
        getWithdrawal,
        getTransaction
    } = useGlobalContext()

    // getWithdrawalFunc(userId)
    useEffect(() => {
        getProviderWallet(userId)
        getWithdrawal(userId)
        getTransaction(userId)
    }, []);
    const [activeNav, setActiveNav] = useState(1);
    // const data = {
    //     wallets: [
    //         {
    //             bal: "000.0",
    //             dateCreated: "21 July 2024 at 23:54:31 UTC+1",
    //             dateModified: "29 October 2024 at 18:25:18 UTC+1",
    //             name: "escrow",
    //         },
    //         {
    //             bal: "000.0",
    //             dateCreated: "21 July 2024 at 23:56:23 UTC+1",
    //             dateModified: "29 November 2024 at 18:28:02 UTC+1",
    //             name: "main",
    //         },
    //         {
    //             bal: "0",
    //             dateCreated: "20 October 2024 at 11:38:01 UTC+1",
    //             dateModified: "20 October 2024 at 11:38:31 UTC+1",
    //             name: "referral",
    //         },
    //     ],
    // };
    const navData = [
        { id: 1, title: "Transaction", value: 1 },
        { id: 2, title: "Withdrawal", value: 2 },
    ]
    return (
        <div className="pb-10">
            <div>
                <p className="text-xl text-text_1 font-semibold">Payments</p>
                <p className="text-base text-text_2 mt-1    ">
                    Here’re all the payments so far.
                </p>
            </div>

            <div className="">
                {
                    isGettingProviderWallet ?
                        <div className="min-h-[249px] flex_center"  >
                            <Loader />
                        </div>
                        :

                        <div className="flex flex-wrap gap-5 items-center mt-7">
                            {(data?.wallets || [
                                { name: "Available Balance", bal: String(data?.balance ?? 0) },
                                { name: "Pending Withdrawals", bal: String(data?.pendingBalance ?? 0) },
                                { name: "Total Revenue Earned", bal: String(data?.totalEarnings ?? 0) },
                            ]).map(({ name, bal }, i) => {
                                return <BoxDetails name={name} bal={bal} key={i} />;
                            })}
                        </div>
                }
            </div>

            <div className="mt-5 flex ">
                {navData?.map(({ id, title, value }) => {
                    return (
                        <button
                            key={id}
                            className={` py-3 px-4 ${activeNav === value
                                ? "bg-primary_b_dark  text-white"
                                : "bg-gray-50"
                                }`}
                            onClick={() => setActiveNav(value)}
                        >
                            {title}
                        </button>
                    );
                })}
            </div>

            {activeNav === 1 && <TransactionDetailsTable />}
            {activeNav === 2 && <WithdrawalDetailsTable />}
        </div>
    );
};

export default WalletsDetailsPanel;
