import { CgMoreO } from "react-icons/cg";
import { MdOutlineDeleteOutline } from "react-icons/md";
import { Link } from "react-router-dom";
import { useGlobalContext } from "../../context/ContextExport";
import CustomButton from "../common/CustomButton";
import toast from "react-hot-toast";

const OrderAction = ({ row }) => {
    const { deleteItem, deleteItemId, getOrders } = useGlobalContext();

    const order = row.original || {};
    // Orders with recorded payments or active escrow progression are protected legal financial records
    const isProtected = order.paymentStatus === "paid" || 
                        ["confirmed", "provider_en_route", "service_started", "completed", "approved", "disputed", "refunded"].includes(order.orderStatus);

    const handleDelete = () => {
        if (isProtected) {
            toast.error("This order is a protected financial/escrow record and cannot be deleted. Manage or resolve it in Order Details.");
            return;
        }

        if (confirm("Are you sure you want to delete this unpaid draft booking?")) {
            deleteItem("orders", order.id, getOrders);
        }
    };

    return (
        <div>
            <div className="flex gap-3 items-center">
                <CustomButton
                    showAnimation={order.id === deleteItemId}
                    loaderSize={"15px"}
                    className={`text-sm rounded-md btn ${isProtected ? "text-gray-300 hover:text-gray-400" : "text-red-500"}`}
                    onClick={handleDelete}
                    title={isProtected ? "Protected financial record (cannot be deleted)" : "Delete unpaid draft"}
                    animationColor={"text-red-600"}
                >
                    <MdOutlineDeleteOutline />
                </CustomButton>

                <Link 
                    to={order.orderType === "consultation" ? `/field-experts/consultation/${order.id}` : `/orders/${order.id}`} 
                    title={order.orderType === "consultation" ? "View Forensic Consultation Session & Dispute Resolution" : "View Order Details"}
                >
                    <button className="text-sm text-primary_b_dark rounded-md hover:text-primary transition">
                        <CgMoreO />
                    </button>
                </Link>
            </div>
        </div>
    );
};

export default OrderAction;
