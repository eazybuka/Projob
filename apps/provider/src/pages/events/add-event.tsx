import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator,
} from "@/components/ui/breadcrumb.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Input } from "@/components/ui/input.tsx";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group.tsx";
import { Button } from "@/components/ui/button.tsx";
import { useNavigate } from "react-router-dom";
import { ProgressBar } from "@/components/ui/progress-bars.tsx";
import { useEventCreation } from "@/context/event-creation-context";
import { toast } from "sonner";
import { z } from "zod";

const eventBasicsSchema = z.object({
    title: z.string().trim().min(3, "Please enter an event name (at least 3 characters)").max(100, "Event name must be at most 100 characters"),
    category: z.string().min(1, "Please select an event category"),
    providerName: z.string().trim().max(80, "Organiser name must be at most 80 characters"),
    description: z.string().trim().min(20, "Please enter a short description for your event (at least 20 characters)").max(5000, "Description must be at most 5,000 characters"),
});
import type { EventCategory, EventType } from "@easybuka/shared";

const EVENT_CATEGORIES: { label: string; value: EventCategory }[] = [
    { label: "Business & Networking", value: "Business & Networking" },
    { label: "Technology & Startups", value: "Technology" },
    { label: "Education & Workshop", value: "Education & Workshop" },
    { label: "Music & Concerts", value: "Music & Concerts" },
    { label: "Arts & Culture", value: "Arts & Culture" },
    { label: "Food & Drink", value: "Food & Drink" },
    { label: "Health & Wellness", value: "Health & Wellness" },
    { label: "Sports & Fitness", value: "Sports" },
    { label: "Religion & Spirituality", value: "Religion & Spirituality" },
    { label: "Other", value: "Other" },
];

function AddEventPage() {
    const navigate = useNavigate();
    const { eventData, updateEventData } = useEventCreation();

    const handleContinue = () => {
        const parsed = eventBasicsSchema.safeParse({
            title: eventData.title || "",
            category: eventData.category || "",
            providerName: eventData.providerName || "",
            description: eventData.description || "",
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return;
        }
        navigate("/events/add-event/step-2");
    };

    return (
        <div className="py-4 pb-12 px-2.5 sm:px-4 md:px-6">
            <div className="pb-3">
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Add New Event (Step 1 of 3)</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <h1 className="lg:text-2xl text-lg font-bold text-start text-gray-900">
                General Event Information
            </h1>
            <p className="text-sm text-gray-500 text-start mt-1">
                Provide core details so attendees understand what your event is all about.
            </p>

            <div className="lg:w-[60%] pt-4">
                <ProgressBar progressValues={[100, 0, 0]} />
            </div>

            <div className="lg:w-[50%] mt-6 space-y-5 text-start">
                {/* Event Name */}
                <div>
                    <Label className="font-medium text-gray-700">Event Title *</Label>
                    <Input
                        placeholder="e.g. Lagos Tech Fest 2026"
                        className="mt-1"
                        value={eventData.title || ""}
                        onChange={(e) => updateEventData({ title: e.target.value })}
                    />
                </div>

                {/* Event Category */}
                <div>
                    <Label className="font-medium text-gray-700">Event Category *</Label>
                    <Select
                        value={eventData.category || "Business & Networking"}
                        onValueChange={(val) => updateEventData({ category: val as EventCategory })}
                    >
                        <SelectTrigger className="w-full mt-1 bg-white">
                            <SelectValue placeholder="Select Event Category" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup>
                                {EVENT_CATEGORIES.map((cat) => (
                                    <SelectItem key={cat.value} value={cat.value}>
                                        {cat.label}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                </div>

                {/* Event Host Name */}
                <div>
                    <Label className="font-medium text-gray-700">Organizer / Host Display Name</Label>
                    <Input
                        placeholder="e.g. Tech Innovators Hub"
                        className="mt-1"
                        value={eventData.providerName || ""}
                        onChange={(e) => updateEventData({ providerName: e.target.value })}
                    />
                </div>

                {/* Event Description */}
                <div>
                    <Label className="font-medium text-gray-700">Event Description *</Label>
                    <Textarea
                        placeholder="Explain the highlights, agenda, key speakers, or what attendees can expect..."
                        className="mt-1 min-h-[120px]"
                        value={eventData.description || ""}
                        onChange={(e) => updateEventData({ description: e.target.value })}
                    />
                </div>

                {/* Physical vs Virtual */}
                <div className="pt-2">
                    <Label className="font-medium text-gray-700 mb-2 block">Event Format *</Label>
                    <RadioGroup
                        value={eventData.eventType || "physical"}
                        onValueChange={(val) => updateEventData({ eventType: val as EventType })}
                        className="flex gap-6 mt-1"
                    >
                        <div className="flex items-center space-x-2 border rounded-lg p-3 px-4 cursor-pointer hover:bg-gray-50 flex-1">
                            <RadioGroupItem value="physical" id="physical" />
                            <Label htmlFor="physical" className="cursor-pointer font-medium">
                                In-Person Venue
                            </Label>
                        </div>
                        <div className="flex items-center space-x-2 border rounded-lg p-3 px-4 cursor-pointer hover:bg-gray-50 flex-1">
                            <RadioGroupItem value="virtual" id="virtual" />
                            <Label htmlFor="virtual" className="cursor-pointer font-medium">
                                Virtual / Online
                            </Label>
                        </div>
                    </RadioGroup>
                </div>

                {/* Continue button */}
                <div className="pt-6">
                    <Button
                        className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-semibold px-6 py-5 w-full shadow-sm"
                        onClick={handleContinue}
                    >
                        Proceed to Date, Time & Venue
                    </Button>
                </div>
            </div>
        </div>
    );
}

export default AddEventPage;