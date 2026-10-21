import { CiSearch } from "react-icons/ci";
import CustomTable from "../../components/common/CustomTable";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Landmark } from "lucide-react";
import { WalletColumn } from "../../components/wallets/WalletColumn";
import { useGlobalContext } from "../../context/ContextExport";

export const Wallet = () => {
    const { providers, getUserWallet, isGettingWalletUsers, isGettingUsers, walletUsers, getAlluser, users } = useGlobalContext()
    const [roleFilter, setRoleFilter] = useState("");
    const [searchTerm, setSearchTerm] = useState("");
    const [filteredData, setFilteredData] = useState([]);


    useEffect(() => {
        getUserWallet()
        getAlluser()
        setRoleFilter("")
    }, []);


    useEffect(() => {
        let d = [];
        users?.map((eachUser) => {
            walletUsers?.map((wallet) => {
                if (wallet?.id == eachUser?.userId) {
                    d.push(eachUser)
                }
            })

        })
        setFilteredData(d)


    }, [users, walletUsers]);





    useEffect(() => {
        const results = providers?.filter((item) => {
            const matchesSearch =
                item?.fullName?.toLowerCase()
                    .includes(searchTerm.toLowerCase()) ||
                item?.userType?.toLowerCase().includes(searchTerm.toLowerCase())
            const matchesRole = roleFilter
                ? item?.userType?.toLowerCase() === roleFilter.toLowerCase()
                : true;

            return matchesSearch && matchesRole;
        });

        setFilteredData(results);
    }, [searchTerm, roleFilter]);

    const handleSearch = (e) => {
        setSearchTerm(e.target.value);
    };

    return (
        <div>
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                    <p className="text-xl text-text_1 font-semibold">Provider Wallets</p>
                    <p className="text-base text-text_2 mt-1">
                        Details of all individual Providers wallet accounts
                    </p>
                </div>
                <Link
                    to="/treasury"
                    className="inline-flex items-center gap-2 px-4 py-2 bg-primary_b hover:bg-primary_b_dark text-white text-xs font-bold rounded-xl shadow-sm transition-all"
                >
                    <Landmark className="w-4 h-4 text-amber-400" />
                    <span>View Platform Treasury (3 Wallets)</span>
                </Link>
            </div>

            <div>
                <div className="flex items-center justify-between">
                    {/* Search Input */}
                    <div className="mt-5 relative">
                        <input
                            name="full_name"
                            type="text"
                            className="input pl-8 py-2 max-w-[250px]"
                            value={searchTerm}
                            onChange={handleSearch}
                            placeholder="Search"
                        />
                        <CiSearch className="absolute top-1/2 -translate-y-1/2 text-lg left-2" />
                    </div>
                </div>

                {/* Data Table */}
                <CustomTable
                    isPaginated={true}
                    data={filteredData}
                    columns={WalletColumn}
                    showAnimation={isGettingUsers && isGettingWalletUsers}
                // showAnimation={isLoading}

                />



            </div>
        </div>
    );
};
