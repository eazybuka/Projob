import CourseCard from "./CourseCard";

const CoursePanel = ({ filteredData }) => {
    return (
        <div className="mt-10">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-4">
                {filteredData?.map((item, i) => {
                    return <CourseCard key={i} item={item} />;
                })}
            </div>
        </div>
    );
};

export default CoursePanel;
