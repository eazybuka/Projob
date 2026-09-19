
import { CgMoreO } from "react-icons/cg";
import { MdOutlineDeleteOutline } from "react-icons/md";
import { Link } from "react-router-dom";
import { useGlobalContext } from "../../context/ContextExport";
import CustomButton from "../common/CustomButton";

const OrderAction = ({ row }) => {

    const { deleteItem, deleteItemId, getOrders } = useGlobalContext()


    const handleDelete = () => {
        if (
            confirm(
                "Are you sure you want to Delete this order",

            )) {
            deleteItem("orders", row.original.id, getOrders)
        }
    }

    return (
        <div>
            <div className="flex gap-3 items-center">
                <CustomButton
                    showAnimation={row.original.id === deleteItemId}
                    loaderSize={"15px"}
                    className="text-sm text-red-500 rounded-md btn"
                    onClick={handleDelete}
                    animationColor={"text-red-600"}
                >
                    <MdOutlineDeleteOutline />
                </CustomButton>

                <Link to={`/orders/${row.original.id}`}>
                    <button className="text-sm text-primary_b_dark rounded-md">
                        <CgMoreO />
                    </button>
                </Link>
            </div>
        </div>
    );
};

export default OrderAction;
