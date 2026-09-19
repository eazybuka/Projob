import { CiSearch } from "react-icons/ci";
import CustomTable from "../../components/common/CustomTable";
import { userColumns } from "../../components/users/UsersColumn";

import { useEffect, useState } from "react";
import { useGlobalContext } from "../../context/ContextExport";

export const Users = () => {
    const { getAlluser, users, isGettingUsers } = useGlobalContext()
    const [searchTerm, setSearchTerm] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [filteredData, setFilteredData] = useState([]);

    useEffect(() => {
        getAlluser()
    }, []);

    useEffect(() => {
        setFilteredData(users)
    }, [users]);

    // Filter data based on search term and role filter
    useEffect(() => {
        const results = users?.filter((item) => {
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

    const handleRoleChange = (e) => {
        setRoleFilter(e.target.value);
    };
    // console.log(filteredData);

    return (
        <div>
            <div>
                <p className="text-xl text-text_1 font-semibold">Users</p>
                <p className="text-base text-text_2 mt-1">
                    Details of all users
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

                    {/* Role Filter Dropdown */}
                    <div>
                        <select
                            name="role"
                            className="border input px-2 py-2"
                            aria-label="User status"
                            value={roleFilter}
                            onChange={handleRoleChange}
                        >
                            <option value="">All</option>
                            <option value="provider">Provider</option>
                            <option value="client">Client</option>
                        </select>
                    </div>
                </div>

                {/* Data Table */}
                <CustomTable
                    isPaginated={true}
                    data={filteredData}
                    columns={userColumns}
                    showAnimation={isGettingUsers}
                />
            </div>
        </div>
    );
};
