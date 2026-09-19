import { formatPrice } from "../../lib/func";

const BoxDetails = ({ name, bal }) => {
    // console.log("bal", bal);
    return (
        <div className="bg-primary_b text-white p-6 rounded-lg shadow-md w-full max-w-[17.625rem]  ">
            <div className="text-lg min-h-[1.125rem] capitalize font-bold ">{name}</div>
            <div className="text-4xl font-semibold mt-1 italic ">
                {formatPrice(String(bal || 0).split(".")[0])}{" "}
                <sub className="text-xs">.00</sub>{" "}
            </div>
            <div className="text-xs text-[#B0B9EE] mt-2">
                Updated few seconds ago
            </div>
        </div>
    );
};

export default BoxDetails;
