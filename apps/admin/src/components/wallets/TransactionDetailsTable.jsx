import { useEffect, useState } from "react";
import CustomTable from "../common/CustomTable";
import { TransactionColumn } from "./TransactiondetailsColumn";
import { useGlobalContext } from "../../context/ContextExport";

const TransactionDetailsTable = () => {
    const {
        transaction: data,
        isGettingTransaction

    } = useGlobalContext()

    useEffect(() => {
        setFilteredData(data)

    }, [data]);

    // const data = [
    //     {
    //         documentID: "0gxzx1Qwy17g3fc3",
    //         dateCreated: "27 October 2024",
    //         description: "Top-up main wallet successfully.",
    //         transactionAmount: "4000.0",
    //         transactionId: "0Bgxzyqfqewapaspgp",
    //         transactionRef: "F320410-277782740.01:037",
    //         type: "credit",
    //         userId: "3PmWmnBmjYsWXDJF5ZXjNWjtpZ",
    //         wallet: "main",
    //     },
    //     {
    //         documentID: "B0tgyanqfowgzsaqzgqp",
    //         dateCreated: "27 October 2024",
    //         description: "Payment for event Gaming Week",
    //         transactionAmount: "2000",
    //         transactionId: "90df2BkNeyaQbmk5pqzy",
    //         transactionRef: "F37910248438902",
    //         type: "debit",
    //         userId: "3PmWmnBmjYsWXDJF5ZXjNWjtpZ",
    //         wallet: "referal",
    //     },
    //     {
    //         documentID: "H5EtPfBzakztwwxnyfC",
    //         dateCreated: "26 October 2024",
    //         description: "Payment for recent Gaming event",
    //         transactionAmount: "1800",
    //         transactionId: "F779200238409102",
    //         transactionRef: "F3790369416307",
    //         type: "credit",
    //         userId: "3PmWmnBmjYsWXDJF5ZXjNWjtpZ",
    //         wallet: "main",
    //     },
    // ];

    // const [searchTerm, setSearchTerm] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [filteredData, setFilteredData] = useState(data);

    // Filter data based on search term and role filter
    useEffect(() => {
        const results = data?.filter((item) => {
            const matchesRole = roleFilter
                ? item.type?.toLowerCase() === roleFilter?.toLowerCase() ||
                item.wallet?.toLowerCase() === roleFilter?.toLowerCase()
                : true;

            return matchesRole;
        });

        setFilteredData(results);
    }, [roleFilter]);

    // const handleSearch = (e) => {
    //     setSearchTerm(e.target.value);
    // };

    const handleRoleChange = (e) => {
        setRoleFilter(e.target.value);
    };

    return (
        <div className="mt-10">
            <div className="flex items-center justify-between">
                {/* Role Filter Dropdown */}
                {/* <h3 className="font-semibold text-xl ">Withdrawal </h3> */}
                <h3 className="font-semibold text-xl ">Transactions</h3>
                <div className="flex items-center justify-between ">
                    <select
                        name="role"
                        className="border input px-2 py-3"
                        aria-label="User status"
                        value={roleFilter}
                        onChange={handleRoleChange}
                    >
                        <option value="">All</option>
                        <option value="credit">Credit</option>
                        <option value="debit">Debit</option>
                        <option value="main">Main Wallet</option>
                        <option value="escrow">Escrow</option>
                        <option value="referral">Referral</option>
                    </select>
                </div>
            </div>
            <CustomTable
                isPaginated={true}
                data={filteredData}
                columns={TransactionColumn}
                showAnimation={isGettingTransaction}
            />
        </div>
    );
};

export default TransactionDetailsTable;
