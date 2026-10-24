import React, { useRef } from "react";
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
import { Button } from "@/components/ui/button.tsx";
import { useNavigate } from "react-router-dom";
import { File as FileIcon, Upload, Trash2, ArrowLeft } from "lucide-react";
import { ProgressBar } from "@/components/ui/progress-bars.tsx";
import { useEventCreation } from "@/context/event-creation-context";
import { toast } from "sonner";
import { z } from "zod";
import { imageFile } from "@/lib/validation";

const eventWhereSchema = z
    .object({
        startDateTime: z.string().min(1, "Please specify the event start date and time"),
        endDateTime: z.string().min(1, "Please specify the event end date and time"),
        eventType: z.string(),
        venueName: z.string().trim().max(120, "Venue name must be at most 120 characters"),
        venueAddress: z.string().trim().max(200, "Venue address must be at most 200 characters"),
        venueCity: z.string().trim().max(60, "City must be at most 60 characters"),
        venueState: z.string().trim().max(60, "State must be at most 60 characters"),
        virtualJoinUrl: z.string().trim().max(500, "Link must be at most 500 characters"),
        virtualInstructions: z.string().trim().max(1000, "Instructions must be at most 1,000 characters"),
    })
    .superRefine((v, ctx) => {
        if (v.startDateTime && new Date(v.startDateTime) <= new Date()) {
            ctx.addIssue({ code: "custom", path: ["startDateTime"], message: "The event must start in the future" });
        }
        if (v.startDateTime && v.endDateTime && new Date(v.endDateTime) <= new Date(v.startDateTime)) {
            ctx.addIssue({ code: "custom", path: ["endDateTime"], message: "Event end time must be after the start time" });
        }
        if (v.eventType === "physical") {
            if (!v.venueName || !v.venueAddress) {
                ctx.addIssue({ code: "custom", path: ["venueName"], message: "Please provide venue name and address for in-person events" });
            }
        } else if (!z.url({ protocol: /^https?$/ }).safeParse(v.virtualJoinUrl).success) {
            ctx.addIssue({ code: "custom", path: ["virtualJoinUrl"], message: "Please provide a valid meeting/stream link (starting with https://)" });
        }
    });

function AddEventPage2() {
    const navigate = useNavigate();
    const { eventData, updateEventData, bannerFile, setBannerFile } = useEventCreation();
    const fileInputRef = useRef<HTMLInputElement>(null);

    const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (file) {
            const parsedFile = imageFile.safeParse(file);
            if (!parsedFile.success) {
                toast.error(parsedFile.error.issues[0].message);
                return;
            }
            setBannerFile(file);
        }
    };

    const handleContinue = () => {
        const parsed = eventWhereSchema.safeParse({
            startDateTime: eventData.startDateTime || "",
            endDateTime: eventData.endDateTime || "",
            eventType: eventData.eventType || "physical",
            venueName: eventData.venueName || "",
            venueAddress: eventData.venueAddress || "",
            venueCity: eventData.venueCity || "",
            venueState: eventData.venueState || "",
            virtualJoinUrl: eventData.virtualJoinUrl || "",
            virtualInstructions: eventData.virtualInstructions || "",
        });
        if (!parsed.success) {
            toast.error(parsed.error.issues[0]?.message || "Please check the form");
            return;
        }

        navigate("/events/add-event/step-3");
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
                            <BreadcrumbLink href="/events/add-event">Step 1</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Date, Time & Venue (Step 2 of 3)</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <h1 className="lg:text-2xl text-lg font-bold text-start text-gray-900">
                Event Schedule & Location
            </h1>
            <p className="text-sm text-gray-500 text-start mt-1">
                Set when and where your event takes place, and upload a captivating banner.
            </p>

            <div className="lg:w-[60%] pt-4">
                <ProgressBar progressValues={[100, 100, 0]} />
            </div>

            <div className="lg:w-[50%] mt-6 space-y-6 text-start">
                {/* Event Banner Upload */}
                <div>
                    <Label className="font-medium text-gray-700 block mb-2">Event Banner Image</Label>
                    <div
                        onClick={() => fileInputRef.current?.click()}
                        className="w-full h-44 border-2 border-dashed border-gray-300 rounded-xl cursor-pointer hover:border-[#E6C34F] transition-colors flex flex-col items-center justify-center gap-2 bg-gray-50 hover:bg-yellow-50/20 overflow-hidden relative"
                    >
                        {bannerFile ? (
                            <div className="flex flex-col items-center p-4 text-center">
                                <FileIcon className="w-10 h-10 text-[#CCAB46] mb-1" />
                                <span className="text-sm font-medium text-gray-800 truncate max-w-xs">
                                    {bannerFile.name}
                                </span>
                                <span className="text-xs text-gray-500 mt-0.5">
                                    {(bannerFile.size / (1024 * 1024)).toFixed(2)} MB • Click to replace
                                </span>
                            </div>
                        ) : eventData.bannerUrl ? (
                            <img
                                src={eventData.bannerUrl}
                                alt="Banner preview"
                                className="w-full h-full object-cover"
                            />
                        ) : (
                            <div className="flex flex-col items-center text-center p-4">
                                <Upload className="w-8 h-8 text-gray-400 mb-2" />
                                <p className="text-sm font-medium text-gray-700">
                                    Click or drag image to upload banner
                                </p>
                                <p className="text-xs text-gray-400 mt-1">
                                    Recommended 16:9 ratio, max 5MB (PNG, JPG, WebP)
                                </p>
                            </div>
                        )}
                    </div>

                    <input
                        ref={fileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={handleFileChange}
                        className="hidden"
                    />

                    {bannerFile && (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="text-red-600 hover:text-red-700 hover:bg-red-50 text-xs mt-1 px-0 flex items-center gap-1"
                            onClick={() => setBannerFile(null)}
                        >
                            <Trash2 size={13} /> Remove custom image
                        </Button>
                    )}
                </div>

                {/* Schedule Start & End */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                        <Label className="font-medium text-gray-700 block mb-1">
                            Starts At *
                        </Label>
                        <Input
                            type="datetime-local"
                            value={eventData.startDateTime || ""}
                            onChange={(e) => updateEventData({ startDateTime: e.target.value })}
                            className="bg-white"
                        />
                    </div>
                    <div>
                        <Label className="font-medium text-gray-700 block mb-1">
                            Ends At *
                        </Label>
                        <Input
                            type="datetime-local"
                            value={eventData.endDateTime || ""}
                            onChange={(e) => updateEventData({ endDateTime: e.target.value })}
                            className="bg-white"
                        />
                    </div>
                </div>

                {/* Venue vs Virtual Location Details */}
                {eventData.eventType === "physical" ? (
                    <div className="space-y-4 pt-2 border-t">
                        <h3 className="font-semibold text-gray-800 text-sm">Physical Venue Details</h3>
                        <div>
                            <Label className="font-medium text-gray-700">Venue / Building Name *</Label>
                            <Input
                                placeholder="e.g. Eko Convention Centre"
                                className="mt-1"
                                value={eventData.venueName || ""}
                                onChange={(e) => updateEventData({ venueName: e.target.value })}
                            />
                        </div>

                        <div>
                            <Label className="font-medium text-gray-700">Street Address *</Label>
                            <Input
                                placeholder="e.g. Plot 1415 Adetokunbo Ademola Street, Victoria Island"
                                className="mt-1"
                                value={eventData.venueAddress || ""}
                                onChange={(e) => updateEventData({ venueAddress: e.target.value })}
                            />
                        </div>

                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <Label className="font-medium text-gray-700">City</Label>
                                <Input
                                    placeholder="Lagos"
                                    className="mt-1"
                                    value={eventData.venueCity || ""}
                                    onChange={(e) => updateEventData({ venueCity: e.target.value })}
                                />
                            </div>
                            <div>
                                <Label className="font-medium text-gray-700">State</Label>
                                <Input
                                    placeholder="Lagos State"
                                    className="mt-1"
                                    value={eventData.venueState || ""}
                                    onChange={(e) => updateEventData({ venueState: e.target.value })}
                                />
                            </div>
                        </div>
                    </div>
                ) : (
                    <div className="space-y-4 pt-2 border-t">
                        <h3 className="font-semibold text-gray-800 text-sm">Virtual Event Access</h3>
                        <div>
                            <Label className="font-medium text-gray-700">Platform</Label>
                            <Input
                                placeholder="e.g. Zoom, Google Meet, YouTube Live"
                                className="mt-1"
                                value={eventData.virtualPlatform || "Zoom"}
                                onChange={(e) => updateEventData({ virtualPlatform: e.target.value as any })}
                            />
                        </div>

                        <div>
                            <Label className="font-medium text-gray-700">Meeting / Stream URL *</Label>
                            <Input
                                placeholder="https://zoom.us/j/123456789 or private live stream link"
                                className="mt-1"
                                value={eventData.virtualJoinUrl || ""}
                                onChange={(e) => updateEventData({ virtualJoinUrl: e.target.value })}
                            />
                            <p className="text-xs text-gray-500 mt-1">
                                Note: This link is protected and only revealed to attendees on their confirmed ticket pass.
                            </p>
                        </div>

                        <div>
                            <Label className="font-medium text-gray-700">Access Instructions</Label>
                            <Input
                                placeholder="e.g. Passcode will be sent 30 mins before start"
                                className="mt-1"
                                value={eventData.virtualInstructions || ""}
                                onChange={(e) => updateEventData({ virtualInstructions: e.target.value })}
                            />
                        </div>
                    </div>
                )}

                {/* Navigation Buttons */}
                <div className="flex items-center gap-3 pt-6">
                    <Button
                        variant="outline"
                        className="flex-1 py-5 flex items-center justify-center gap-2"
                        onClick={() => navigate("/events/add-event")}
                    >
                        <ArrowLeft size={16} /> Back
                    </Button>
                    <Button
                        className="bg-[#E6C34F] hover:bg-[#d4b03e] text-gray-950 font-semibold flex-2 py-5 shadow-sm"
                        onClick={handleContinue}
                    >
                        Proceed to Ticketing
                    </Button>
                </div>
            </div>
        </div>
    );
}

export default AddEventPage2;