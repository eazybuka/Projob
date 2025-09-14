import type {ServicesProps , ConsultationProps} from "../../interfaces/interfaces.ts";

export const ServiceSampleData:ServicesProps[] = [
    {id:1,
        image: "https://placehold.co/40x40/4F46E5/white?text=JD",
        clientName: "John Doe",
        serviceName: "Business Consultation",
        date: "2024-12-15",
        time: "09:00 AM",
        status: "Confirmed"
    },
    {
        id:2,
        image: "https://placehold.co/40x40/10B981/white?text=JS",
        clientName: "Jane Smith",
        serviceName: "Financial Planning",
        date: "2024-12-15",
        time: "11:30 AM",
        status: "Pending"
    },
    {
        id:3,
        image: "https://placehold.co/40x40/F59E0B/white?text=MJ",
        clientName: "Mike Johnson",
        serviceName: "Legal Advisory",
        date: "2024-12-16",
        time: "02:00 PM",
        status: "Completed"
    },
    {
        id:4,
        image: "https://placehold.co/40x40/EF4444/white?text=SW",
        clientName: "Sarah Wilson",
        serviceName: "Marketing Strategy",
        date: "2024-12-16",
        time: "04:30 PM",
        status: "Cancelled"
    },
    {
        id:5,
        image: "https://placehold.co/40x40/8B5CF6/white?text=DB",
        clientName: "David Brown",
        serviceName: "IT Consultation",
        date: "2024-12-17",
        time: "10:00 AM",
        status: "Confirmed"
    }

];




export const ConsultationSampleData:ConsultationProps[] = [
    {id:1,
        image: "https://placehold.co/40x40/4F46E5/white?text=JD",
        clientName: "John Doe",
       consultationName: "Business Consultation",
        mode:'Virtual',
        date: "2024-12-15",
        time: "09:00 AM",
        status: "Confirmed"
    },
    {
        id:2,
        image: "https://placehold.co/40x40/10B981/white?text=JS",
        clientName: "Jane Smith",
        consultationName: "Business Consultation",
        mode:'Physical',
        date: "2024-12-15",
        time: "11:30 AM",
        status: "Pending"
    },
    {
        id:3,
        image: "https://placehold.co/40x40/F59E0B/white?text=MJ",
        clientName: "Mike Johnson",
        consultationName: "Business Consultation",
        mode:'Virtual',
        date: "2024-12-16",
        time: "02:00 PM",
        status: "Completed"
    },
    {
        id:4,
        image: "https://placehold.co/40x40/EF4444/white?text=SW",
        clientName: "Sarah Wilson",
        consultationName: "Business Consultation",
        mode:'Physical',
        date: "2024-12-16",
        time: "04:30 PM",
        status: "Cancelled"
    },
    {
        id:5,
        image: "https://placehold.co/40x40/8B5CF6/white?text=DB",
        clientName: "David Brown",
        consultationName: "Business Consultation",
        mode:'Physical',
        date: "2024-12-17",
        time: "10:00 AM",
        status: "Confirmed"
    }

];
