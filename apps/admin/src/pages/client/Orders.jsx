import { CiSearch } from "react-icons/ci";
import CustomTable from "../../components/common/CustomTable";

// import { orderData } from "../../lib/dummyData";
import { useEffect, useState } from "react";
import { orderColumns } from "../../components/orders/OrdersColumn";
import { useGlobalContext } from "../../context/ContextExport";


export const Orders = () => {
    const {
        orders: orderData,
        isGettingOrders,
        getOrders
    } = useGlobalContext()

    useEffect(() => {
        getOrders()
    }, []);

    useEffect(() => {
        setFilteredData(orderData)
    }, [orderData]);

    // console.log("orders", orders)

    const [searchTerm, setSearchTerm] = useState("");
    const [roleFilter, setRoleFilter] = useState("");
    const [filteredData, setFilteredData] = useState([]);
    // console.log("filteredData", filteredData)

    // Filter data based on search term and role filter
    useEffect(() => {
        const results = orderData?.filter((item) => {
            const matchesSearch =
                item.creator
                    ?.toLowerCase()
                    ?.includes(searchTerm?.toLowerCase()) ||
                item?.name?.toLowerCase().includes(searchTerm?.toLowerCase()) || item?.creator?.toLowerCase().includes(searchTerm?.toLowerCase());

            const matchesRole = roleFilter
                ? item.status.toLowerCase() === roleFilter.toLowerCase()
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
        <div className="pb-20" >
            <div>
                <p className="text-xl text-text_1 font-semibold">Orders</p>
                <p className="text-base text-text_2 mt-1">
                    Details of all orders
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
                            <option value="pending">Pending</option>
                            <option value="completed">Completed</option>
                            <option value="cancelled">Cancelled</option>
                        </select>
                    </div>
                </div>

                {/* Data Table */}
                <CustomTable
                    isPaginated={true}
                    data={filteredData}
                    columns={orderColumns}
                    showAnimation={isGettingOrders}
                />
            </div>
        </div>
    );
};
