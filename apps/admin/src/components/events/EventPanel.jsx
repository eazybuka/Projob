
import EventCard from "./EventCard";

const EventPanel = ({ filteredData }) => {


    return (
        <div className="mt-10 ">
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4  gap-4">
                {filteredData?.map((item, i) => {
                    return <EventCard key={i} item={item} />;
                })}
            </div>
        </div>
    );
};

export default EventPanel;
