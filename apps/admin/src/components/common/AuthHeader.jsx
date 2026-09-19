const AuthHeader = ({ title, des, children }) => {
    return (
        <div>
            <div className="bg-white rounded-[0.625rem] py-8 px-4 md:p-8 ">
                {/* title and describtion */}
                <div className="text-center mb-8">
                    <p className="text-2xl font-bold  text-primary_text_1 ">
                        {title}
                    </p>
                    <p className=" text-sm text-text_3 ">{des}</p>
                </div>
                <div className="w-full"> {children}</div>
            </div>
        </div>
    );
};

export default AuthHeader;
