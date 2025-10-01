import type {ServicesProps, ConsultationProps, CourseProps, WalletProps} from "../../interfaces/interfaces.ts";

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



export const CourseSampleData:CourseProps[] = [
    {
        id: 1,
        image: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=150&h=150&fit=crop&crop=face",
        clientName: "Sarah Johnson",
        courseName: "Initial Health Assessment",
        date: "2024-09-20",
        time: "09:30 AM",
        status: "passed"
    },
    {
        id: 2,
        image: "https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&h=150&fit=crop&crop=face",
        clientName: "Michael Chen",
        courseName: "Follow-up Consultation",
        date: "2024-09-18",
        time: "02:15 PM",
        status: "ungraded"
    },
    {
        id: 3,
        image: "https://images.unsplash.com/photo-1438761681033-6461ffad8d80?w=150&h=150&fit=crop&crop=face",
        clientName: "Emma Rodriguez",
        courseName: "Nutrition Planning Session",
        date: "2024-09-22",
        time: "11:00 AM",
        status: "passed"
    },
    {
        id: 4,
        image: "https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&h=150&fit=crop&crop=face",
        clientName: "David Thompson",
        courseName: "Quarterly Review",
        date: "2024-09-19",
        time: "03:45 PM",
        status: "ungraded"
    },
    {
        id: 5,
        image: "https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=150&h=150&fit=crop&crop=face",
        clientName: "Lisa Wang",
        courseName: "Mental Health Check-in",
        date: "2024-09-21",
        time: "10:30 AM",
        status: "passed"
    },
    {
        id: 6,
        image: "https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&h=150&fit=crop&crop=face",
        clientName: "James Martinez",
        courseName: "Career Development Session",
        date: "2024-09-17",
        time: "01:00 PM",
        status: "ungraded"
    },
    {
        id: 7,
        image: "https://images.unsplash.com/photo-1489424731084-a5d8b219a5bb?w=150&h=150&fit=crop&crop=face",
        clientName: "Amanda Foster",
        courseName: "Fitness Assessment",
        date: "2024-09-23",
        time: "08:15 AM",
        status: "passed"
    },
    {
        id: 8,
        image: "https://images.unsplash.com/photo-1507591064344-4c6ce005b128?w=150&h=150&fit=crop&crop=face",
        clientName: "Robert Kim",
        courseName: "Financial Planning Review",
        date: "2024-09-16",
        time: "04:30 PM",
        status: "ungraded"
    },
    {
        id: 9,
        image: "https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&h=150&fit=crop&crop=face",
        clientName: "Rachel Green",
        courseName: "Project Strategy Meeting",
        date: "2024-09-24",
        time: "12:00 PM",
        status: "passed"
    },
    {
        id: 10,
        image: "https://images.unsplash.com/photo-1506794778202-cad84cf45f1d?w=150&h=150&fit=crop&crop=face",
        clientName: "Alex Turner",
        courseName: "Legal Consultation",
        date: "2024-09-25",
        time: "05:00 PM",
        status: "ungraded"
    },
    {
        id: 11,
        image: "https://images.unsplash.com/photo-1551836022-d5d88e9218df?w=150&h=150&fit=crop&crop=face",
        clientName: "Grace Liu",
        courseName: "Design Review Session",
        date: "2024-09-15",
        time: "09:45 AM",
        status: "passed"
    },
    {
        id: 12,
        image: "https://images.unsplash.com/photo-1519085360753-af0119f7cbe7?w=150&h=150&fit=crop&crop=face",
        clientName: "Marcus Johnson",
        courseName: "Technical Assessment",
        date: "2024-09-26",
        time: "07:30 PM",
        status: "ungraded"
    }
];










export const SampleWalletData: WalletProps[] = [
    {
        id: 1,
        description: "Monthly salary deposit",
        price: "+$3,500.00",
        date: "2025-09-28"
    },
    {
        id: 2,
        description: "Grocery shopping at Whole Foods",
        price: "-$142.35",
        date: "2025-09-27"
    },
    {
        id: 3,
        description: "Netflix subscription",
        price: "-$15.99",
        date: "2025-09-26"
    },
    {
        id: 4,
        description: "Freelance project payment",
        price: "+$850.00",
        date: "2025-09-25"
    },
    {
        id: 5,
        description: "Gas station fill-up",
        price: "-$62.50",
        date: "2025-09-24"
    },
    {
        id: 6,
        description: "Restaurant dinner",
        price: "-$89.20",
        date: "2025-09-23"
    },
    {
        id: 7,
        description: "Amazon purchase",
        price: "-$234.99",
        date: "2025-09-22"
    },
    {
        id: 8,
        description: "Investment dividend",
        price: "+$125.50",
        date: "2025-09-20"
    },
    {
        id: 9,
        description: "Gym membership",
        price: "-$45.00",
        date: "2025-09-19"
    },
    {
        id: 10,
        description: "Coffee shop",
        price: "-$6.75",
        date: "2025-09-18"
    }
];