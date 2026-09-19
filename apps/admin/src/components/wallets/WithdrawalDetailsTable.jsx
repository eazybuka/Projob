import { useEffect, useState } from "react";
import CustomTable from "../common/CustomTable";

import { WithdrawalColumn } from "./WithdrawalDetailsColumn";
import { useGlobalContext } from "../../context/ContextExport";

const WithdrawalDetailsTable = () => {
    const {
        withdrawal: data,
        isGettingWithdrawal
    } = useGlobalContext()
    useEffect(() => {
        setFilteredData(data)

    }, [data]);

    // const data = [
    //     {
    //         amount: "2700",
    //         fromWallet: "escrow",
    //         id: "8g4r5tgbnhyt5",
    //         status: "success",
    //         toAccountName: "Adebisi Ademola",
    //         toAccountNo: "4012345678",
    //         toBankCode: "01115",
    //         toBankName: "First Bank",
    //     },
    //     {
    //         amount: "1900",
    //         fromWallet: "main",
    //         id: "4sdfghjkerty",
    //         status: "pending",
    //         toAccountName: "Oluwaseun Oyedele",
    //         toAccountNo: "2011456321",
    //         toBankCode: "50211",
    //         toBankName: "Kuda Bank",
    //     },
    //     {
    //         amount: "5600",
    //         fromWallet: "referral",
    //         id: "7hgfdsertyu",
    //         status: "failed",
    //         toAccountName: "Tolani Adebayo",
    //         toAccountNo: "3012567890",
    //         toBankCode: "01234",
    //         toBankName: "GTBank",
    //     },
    //     {
    //         amount: "8100",
    //         fromWallet: "escrow",
    //         id: "9jhgfdertyu",
    //         status: "success",
    //         toAccountName: "Bamidele Ogundipe",
    //         toAccountNo: "5012345678",
    //         toBankCode: "01567",
    //         toBankName: "Access Bank",
    //     },
    //     {
    //         amount: "4200",
    //         fromWallet: "main",
    //         id: "5kjhgfdserty",
    //         status: "pending",
    //         toAccountName: "Rasheedat Olanrewaju",
    //         toAccountNo: "2011453912",
    //         toBankCode: "50211",
    //         toBankName: "Kuda Bank",
    //     },
    // ];
    // const [searchTerm, setSearchTerm] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [filteredData, setFilteredData] = useState([]);

    // Filter data based on search term and role filter
    useEffect(() => {
        const results = data?.filter((item) => {
            const matchesRole = roleFilter
                ? item.status?.toLowerCase() === roleFilter?.toLowerCase() ||
                item.fromWallet?.toLowerCase() === roleFilter?.toLowerCase()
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
                <h3 className="font-semibold text-xl ">Withdrawal </h3>

                <div className="flex items-center justify-between ">
                    <select
                        name="role"
                        className="border input px-2 py-3"
                        aria-label="User status"
                        value={roleFilter}
                        onChange={handleRoleChange}
                    >
                        <option value="">All</option>
                        <option value="success">Success</option>
                        <option value="pending">Pending</option>
                        <option value="failed">Failed</option>
                        <option value="main">Main Wallet</option>
                        <option value="escrow">Escrow</option>
                        <option value="referral">Referral</option>
                    </select>
                </div>
            </div>
            <CustomTable
                isPaginated={true}
                data={filteredData}
                columns={WithdrawalColumn}
                showAnimation={isGettingWithdrawal}
            />
        </div>
    );
};

export default WithdrawalDetailsTable;
