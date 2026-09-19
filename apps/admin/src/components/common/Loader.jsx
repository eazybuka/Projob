import { ImSpinner9 } from "react-icons/im";

const Loader = ({ size, animationColor, ...props }) => {
    return <div>
        <ImSpinner9 size={size || "20px"} className={`animate-spin mx-auto ${animationColor || "text-primary_b_dark"}  `} {...props} />
    </div>;
};

export default Loader;
