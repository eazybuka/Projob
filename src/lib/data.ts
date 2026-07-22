import type {ConsultationProps, EventProps, ServicesProps} from "../../interfaces/interfaces.ts";

export const ServiceSampleData:ServicesProps[] = [
    {id:1,
        image: "https://placehold.co/40x40/4F46E5/white?text=JD",
        serviceName: "Business Consultation",
        rating:"⭐⭐⭐",
        price:"₦ 10,000",
        date: "2024-12-15",
        time: "09:00 AM",
        duration: "2 hrs"
    },
    {
        id:2,
        image: "https://placehold.co/40x40/10B981/white?text=JS",
        serviceName: "Financial Planning",
        rating:"⭐⭐⭐⭐",
        price:"₦ 50,000",
        date: "2024-12-15",
        time: "11:30 AM",
        duration: "1 hrs"
    },
    {
        id:3,
        image: "https://placehold.co/40x40/F59E0B/white?text=MJ",
        serviceName: "Legal Advisory",
        rating:"⭐⭐",
        price:"₦ 100,000",
        date: "2024-12-16",
        time: "02:00 PM",
        duration: "7 hrs"
    },
    {
        id:4,
        image: "https://placehold.co/40x40/EF4444/white?text=SW",
        serviceName: "Marketing Strategy",
        rating:"⭐⭐⭐",
        price:"₦ 3,000",
        date: "2024-12-16",
        time: "04:30 PM",
        duration: "3 hrs"
    },
    {
        id:5,
        image: "https://placehold.co/40x40/8B5CF6/white?text=DB",
        serviceName: "IT Consultation",
        rating:"⭐⭐⭐⭐",
        price:"5,000",
        date: "2024-12-17",
        time: "10:00 AM",
        duration: "6 hrs"
    }

];


export const EventSampleData:EventProps[] = [
    {id:1,
        image: "https://placehold.co/40x40/4F46E5/white?text=JD",
        eventName: "Business Consultation",
        ticketId:"1",
        Address:"abuja",
        NumberOfTicket:'3',
        date: "2024-12-15",
        time: "09:00 AM",
        duration: "2 hrs"
    },
    {
        id:2,
        image: "https://placehold.co/40x40/10B981/white?text=JS",
        eventName: "Financial Planning",
        ticketId:"2",
        Address:"abuja",
        NumberOfTicket:'5',
        date: "2024-12-15",
        time: "11:30 AM",
        duration: "1 hrs"
    },
    {
        id:3,
        image: "https://placehold.co/40x40/F59E0B/white?text=MJ",
        eventName: "Legal Advisory",
        ticketId:"3",
        Address:"abuja",
        NumberOfTicket:'2',
        date: "2024-12-16",
        time: "02:00 PM",
        duration: "7 hrs"
    },
    {
        id:4,
        image: "https://placehold.co/40x40/EF4444/white?text=SW",
        eventName: "Marketing Strategy",
        ticketId:"4",
        Address:"Lagos",
        NumberOfTicket:'3',
        date: "2024-12-16",
        time: "04:30 PM",
        duration: "3 hrs"
    },
    {
        id:5,
        image: "https://placehold.co/40x40/8B5CF6/white?text=DB",
        eventName: "IT Consultation",
        ticketId:"5",
        Address:"Anambra",
        NumberOfTicket:'3',
        date: "2024-12-17",
        time: "10:00 AM",
        duration: "6 hrs"
    }

];




export const ConsultationSampleData: ConsultationProps[] = [
    {
        id: 1,
        consultationName: "Business Strategy Review",
        mode: "Virtual",
        duration: "45 minutes",
        date: "2024-11-25",
        time: "10:00 AM"
    },
    {
        id: 2,
        consultationName: "Financial Planning Session",
        mode: "In-Person",
        duration: "1 hour",
        date: "2024-11-28",
        time: "2:30 PM"
    },
    {
        id: 3,
        consultationName: "Marketing Strategy Consultation",
        mode: "Virtual",
        duration: "30 minutes",
        date: "2024-12-02",
        time: "9:00 AM"
    },
    {
        id: 4,
        consultationName: "Legal Advisory Meeting",
        mode: "In-Person",
        duration: "1 hour 30 minutes",
        date: "2024-12-05",
        time: "11:00 AM"
    },
    {
        id: 5,
        consultationName: "Tech Stack Consultation",
        mode: "Virtual",
        duration: "1 hour",
        date: "2024-12-08",
        time: "4:00 PM"
    }
];