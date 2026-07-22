import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";

import {Button} from "@/components/ui/button.tsx";

function EventDetailPage() {
   return(
       <div>
           <div className={'py-3'}>
               <Breadcrumb>
                   <BreadcrumbList>
                       <BreadcrumbItem>
                           <BreadcrumbLink href="/bookings">My Orders</BreadcrumbLink>
                       </BreadcrumbItem>
                       <BreadcrumbSeparator />
                       <BreadcrumbItem>
                           <BreadcrumbPage>Event Details</BreadcrumbPage>
                       </BreadcrumbItem>
                   </BreadcrumbList>
               </Breadcrumb>
           </div>

           <Header leftSide={<p>Booking Details</p>} rightSide={

                       <Button variant={'outline'} className={'border-[#FFDB58] border-2 text-[#FFDB58]'}>
                           Download Ticket
                       </Button>

           }/>

           <div className={'text-start text-sm space-y-8'}>
               <div className={''}>
                   <img src={'https://placehold.co/345x183'} alt={'img'} className={'object-fit'}/>
               </div>


               <div>
                   <h1>Event Name</h1>
                   <p>Event Category</p>
               </div>

               <div>
                  <p>Address/link</p>
               </div>


               <div>
                   <h1>July 22, 2025 | 5:00 PM</h1>
                   <p>Duration: 2hrs</p>
               </div>


               <div>
                   <h1>Ticket ID</h1>
                   <p>haidycaie762498b</p>
               </div>

               <div className={'flex'}>
                   <img src={'/scan.svg'} alt={'scan'}/>
               </div>


           </div>
       </div>
   )
}

export default EventDetailPage;