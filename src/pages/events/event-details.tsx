import {useMemo} from "react";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Button} from "@/components/ui/button.tsx";
import {useNavigate} from "react-router-dom";
import {ArchiveIcon} from "lucide-react";
import TicketSalesPieChart from "@/components/ui/pie-chart.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {DataTable, StatusBadge} from "@/components/ui/table.tsx";
import {
    createColumnHelper
} from '@tanstack/react-table';
import type {dataProps} from "../../../interfaces/interfaces.ts";

function EventDetailsPage() {
    const navigate = useNavigate();

    const columnHelper = createColumnHelper<dataProps>();

    const buyerColumns = useMemo(() => [
        columnHelper.accessor('buyerName', {
            header: 'Name of Buyer',
            cell: (info) => (
                <div className="font-medium text-gray-900">
                    {info.getValue()}
                </div>
            ),
        }),
        columnHelper.accessor('amount', {
            header: 'Amount',
            cell: (info) => (
                <div className="font-semibold text-gray-900">
                    ${info.getValue().toLocaleString('en-US', { minimumFractionDigits: 2 })}
                </div>
            ),
        }),
        columnHelper.accessor('quantity', {
            header: 'Quantity',
            cell: (info) => (
                <div className="text-gray-900">
                    {info.getValue()}
                </div>
            ),
        }),
        columnHelper.accessor('dateTime', {
            header: 'Date and Time',
            cell: (info) => (
                <div className="text-gray-600">
                    {info.getValue()}
                </div>
            ),
        }),
        columnHelper.accessor('status', {
            header: 'Status',
            cell: (info) => <StatusBadge status={info.getValue()} />,
        }),
    ], [columnHelper]);


    const sampleData:dataProps[] = [
        {
            id: 1,
            buyerName: "John Doe",
            amount: 1250.00,
            quantity: 5,
            dateTime: "2024-12-01 14:30",
            status: "Completed"
        },
        {
            id: 2,
            buyerName: "Jane Smith",
            amount: 890.50,
            quantity: 3,
            dateTime: "2024-12-01 16:15",
            status: "Pending"
        },
        {
            id: 3,
            buyerName: "Mike Johnson",
            amount: 2100.75,
            quantity: 8,
            dateTime: "2024-12-02 09:20",
            status: "Completed"
        },
        {
            id: 4,
            buyerName: "Sarah Wilson",
            amount: 675.25,
            quantity: 2,
            dateTime: "2024-12-02 11:45",
            status: "Failed"
        },
        {
            id: 5,
            buyerName: "David Brown",
            amount: 1800.00,
            quantity: 6,
            dateTime: "2024-12-02 13:10",
            status: "Completed"
        },
        {
            id: 6,
            buyerName: "Emily Davis",
            amount: 450.80,
            quantity: 1,
            dateTime: "2024-12-03 08:30",
            status: "Pending"
        },
        {
            id: 7,
            buyerName: "Robert Garcia",
            amount: 3200.00,
            quantity: 12,
            dateTime: "2024-12-03 15:20",
            status: "Completed"
        },
        {
            id: 8,
            buyerName: "Lisa Martinez",
            amount: 720.90,
            quantity: 4,
            dateTime: "2024-12-03 17:45",
            status: "Failed"
        }
    ];

    return(
        <div className={'w-full'}>
            <div className={'pt-3'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Event Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={"Field Experts"}  Buttons={
                <div className={'flex items-center gap-4'}>
                <Button className={'border-[#E6C34F] border-2 px-6 py-5 text-[#E6C34F]'} onClick={
                    ()=>{
                        navigate('/events/edit-event')
                    }
                } variant={'outline'}>Edit Event</Button>

                        <ArchiveIcon color={'gray'} size={20} />
                </div>
            }/>



            <div className={'py-4 flex lg:items-start lg:gap-4 gap-10 justify-between text-start lg:w-[80%] flex-col lg:flex-row'}>
<div className={'flex flex-col justify-start gap-5'}>
<h1 className={'text-lg'}>Event Name</h1>
    <div className={'flex flex-col justify-start gap-1 text-start'}>
      <p className={'text-sm'}>20 Jul, 2025</p>
        <p className={'text-sm'}>9:00 AM - 12:00 PM</p>
    </div>

    <Button className={'bg-[#E6C34F] px-6 py-5'} onClick={()=> navigate('/events/check-in-guest')}>CheckIn Attendees</Button>
</div>

                <div className={''}>
<TicketSalesPieChart/>
                </div>

                <div className={'lg:w-[20%]'}>
                    <Card >
                        <CardContent className={'flex flex-col gap-2'}>
                            <h1 className={'text-xs text-start'}>Refund Request</h1>
                            <p className={'text-2xl text-start'}>0</p>
                        </CardContent>

                    </Card>
                 </div>
            </div>

<div>
    <div className={'flex items-center justify-between py-3'}>
<h1 className={'text-lg font-semibold'}>Tickets</h1>
<Button variant={'link'} className={'text-[#CCAB46] '} onClick={()=> navigate('/events/create-ticket')}>Create Ticket</Button>
    </div>
    <DataTable
        data={sampleData}
        columns={buyerColumns}
        searchPlaceholder="Search buyers, amounts, or status..."
        pageSize={5}
        className="mb-8"
    />

</div>

        </div>
    )
}

export default EventDetailsPage;