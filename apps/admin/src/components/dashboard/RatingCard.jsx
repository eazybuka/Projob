import Loader from "../common/Loader";

export default function RatingCard({ title, totalUsers,
    totalOrders,
    totalProviders, isGettingCounts }) {
    return (
        <div className="bg-primary_b text-white p-6 rounded-lg shadow-md w-full ">
            <div className="text-sm"> {title} </div>
            <div className="text-xs mt-1">Current month</div>
            <div className="text-4xl text-green-500 font-bold mt-4">
                {isGettingCounts ?
                    <div>
                        <Loader animationColor={"text-green-500"} />
                    </div>
                    :
                    <>
                        {totalUsers || totalOrders || totalProviders}
                    </>
                }

            </div>
        </div>
    );
}
