import Loader from "./Loader";

const CustomButton = ({ children, showAnimation, loaderSize, animationColor, ...props }) => {
    return <button {...props} >   {showAnimation ? <Loader size={loaderSize} animationColor={animationColor} /> : children}</button>;
};

export default CustomButton;
