import { Button } from "@headlessui/react";

import { IoMdArrowRoundBack } from "react-icons/io";
import { useNavigate } from "react-router-dom";
import EventDetailsPanel from "../../components/events/EventDetailsPanel";

const EventDetails = () => {
    const navigate = useNavigate();

    return (
        <div className="pb-20">
            <Button
                className="rounded-lg border border-light_b  flex items-center gap-2  px-2 py-2 shadow"
                onClick={() => navigate(-1)}
            >
                <IoMdArrowRoundBack />
                <p className="">Back</p>
            </Button>

            <EventDetailsPanel />
        </div>
    );
};

export default EventDetails;
