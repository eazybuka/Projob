import {Header} from "@/components/ui/header.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"

import {DataTable} from "@/components/ui/table.tsx";
import {ConsultationSampleData, ServiceSampleData , CourseSampleData} from "@/lib/data.ts";
import {useConsultationColumns, useServicesColumns , useCoursesColumns} from "@/lib/table/columns.tsx";
import {useNavigate} from "react-router-dom";
import {Edit, Trash2} from "lucide-react";

function BookingsPage() {
    const navigate = useNavigate()

    const handleView = (row: any, url: string) => {
        navigate(`${url}/${row.id}`)
    };

    const handleEdit = (row:any , url:string )=>{
        navigate(`${url}/${row.id}`)

    };




    const  ActionMenuItem =  [
        {
            label: 'Edit Details',
            icon: <Edit className="w-4 h-4" />,
            onClick:(row:any )=> handleEdit(row  ,'/field-experts/consultation-details')
        }
    ]


   const  ActionMenuItemCourses =  [
        {
            label: 'Edit Details',
            icon: <Edit className="w-4 h-4" />,
            onClick:(row:any )=> handleEdit(row  , '/field-experts/course-details')
        },
       {
           label: 'Delete Details',
           icon: <Trash2 className="w-4 h-4" />,
           onClick:(row:any )=> handleEdit(row  , '/field-experts/course-details')
       }
    ]

    return(
        <div className={'overflow-x-hidden'}>
            <Header Title={"My Bookings"} Buttons={
                <Button className={'px-5 py-5 border-[#FFDB58] border-2 text-[#FFDB58]'} variant={'outline'}>
                    Book a Service
                </Button>
            }/>

            {/*card*/}
            <div className={'grid lg:grid-cols-3 md:grid-cols-2 grid-cols-1 gap-4 lg:w-[75%]'}>
                <Card>
                    <CardContent className={'flex flex-col gap-3 justify-start items-start'}>
                        <p className={'text-sm'}>All Bookings</p>
                        <p className={'text-2xl'}>500</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className={'flex flex-col gap-3 justify-start items-start'}>
                        <p className={'text-sm'}>Upcoming Bookings</p>
                        <p className={'text-2xl'}>10</p>
                    </CardContent>
                </Card>

                <Card>
                    <CardContent className={'flex flex-col gap-3 justify-start items-start'}>
                        <p className={'text-sm'}>Past Bookings</p>
                        <p className={'text-2xl'}>200</p>
                    </CardContent>
                </Card>
            </div>

            <div className={'pt-20 overflow-hidden'} >
                <h1 className={'text-start text-2xl mb-4'}>Bookings</h1>
                <Tabs defaultValue="services" className="" >
                    <TabsList>
                        <TabsTrigger value="services">Services</TabsTrigger>
                        <TabsTrigger value="consultations">Consultations</TabsTrigger>
                        <TabsTrigger value="courses">Courses</TabsTrigger>
                    </TabsList>
                    <TabsContent value="services" >
                        <DataTable
                            data={ServiceSampleData}
                            columns={useServicesColumns()}
                            searchPlaceholder="Search services, names, or status..."
                            pageSize={5}
                            enableActions={true}
                            onView={(row) =>{
if(row.status === 'passed') {
return
}
                                handleView(row, 'services')

                            }}
                            className="mb-8 w-full"
                        />
                    </TabsContent>
                    <TabsContent value="consultations">
                        <DataTable
                            data={ConsultationSampleData}
                            columns={useConsultationColumns()}
                            searchPlaceholder="Search consultations, or status..."
                            pageSize={5}
                            className="mb-8 w-full"
                            enableActions={true}
                            onView={(row) => handleView(row, 'consultations')}
 actionMenuItems={ActionMenuItem}
                        />
                    </TabsContent>
                    <TabsContent value="courses">
                        <DataTable
                            data={CourseSampleData}
                            columns={useCoursesColumns()}
                            searchPlaceholder="Search courses, or status..."
                            pageSize={5}
                            className="mb-8 w-full"
                            enableActions={true}
                            onView={(row) => handleView(row, 'course')}
                            actionMenuItems={ActionMenuItemCourses}
                        />
                    </TabsContent>
                </Tabs>
            </div>
        </div>
    )
}

export default BookingsPage;