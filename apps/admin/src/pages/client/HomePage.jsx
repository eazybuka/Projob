import { useEffect } from "react";
import CustomTable from "../../components/common/CustomTable";
import RatingCard from "../../components/dashboard/RatingCard";
import { userColumns } from "../../components/users/UsersColumn";
import { useGlobalContext } from "../../context/ContextExport";
// import { dummyUser } from "../../lib/dummyData";

const HomePage = () => {
    const { recentUsers,
        fetchRecentUsers,
        isGettingRecentUsers,
        fetchActiveUsers,
        fetchCounts,
        totalUsers,
        totalOrders,
        totalProviders,
        isGettingCounts,
    } = useGlobalContext()
    useEffect(() => {
        fetchRecentUsers();
        fetchActiveUsers();
        fetchCounts();
    }, []);
    // console.log("activeUsers", activeUsers)
    return (
        <div className="pb-10">
            <div>
                <p className="text-xl text-text_1 font-semibold">
                    Welcome, Admin!
                </p>
                <p className="text-base text-text_2 mt-1    ">
                    Here’s how your dashboard looks like today
                </p>
            </div>
            <div className="mt-6 flex flex-wrap items-center justify- gap-5">
                <div className="w-full md:max-w-[31%]">
                    <RatingCard title="Number of Users" totalUsers={totalUsers} isGettingCounts={isGettingCounts} />
                </div>

                <div className="w-full md:max-w-[31%]">
                    <RatingCard title="Number of Providers" totalProviders={totalProviders} isGettingCounts={isGettingCounts} />
                </div>

                <div className="w-full md:max-w-[31%]">
                    <RatingCard title="Number of Orders" totalOrders={totalOrders} isGettingCounts={isGettingCounts} />
                </div>


            </div>
            <div className="mt-5">
                <h3 className="text-base font-semibold">Recent Users</h3>
                <CustomTable
                    isPaginated={false}
                    data={recentUsers}
                    columns={userColumns}
                    showAnimation={isGettingRecentUsers}
                />
            </div>
        </div>
    );
};

export default HomePage;
