import { CiSearch } from "react-icons/ci";
import CustomTable from "../../components/common/CustomTable";


import { useEffect, useState } from "react";
import { VerificationColumn } from "./VerificationColumn";
import { useGlobalContext } from "../../context/ContextExport";

export const VerificationPanel = () => {
    const { providers, getAllProviders, isGettingProviders } = useGlobalContext()
    const [searchTerm, setSearchTerm] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [filteredData, setFilteredData] = useState([]);
    // console.log("providers", providers)
    useEffect(() => {
        getAllProviders()
        setRoleFilter("")
    }, []);

    useEffect(() => {
        setFilteredData(providers)
    }, [providers]);


    // Filter data based on search term and role filter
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
            <div>
                <p className="text-xl text-text_1 font-semibold">Providers</p>
                <p className="text-base text-text_2 mt-1">
                    Details of all providers
                </p>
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
                    columns={VerificationColumn}
                    showAnimation={isGettingProviders}
                />
            </div>
        </div>
    );
};
