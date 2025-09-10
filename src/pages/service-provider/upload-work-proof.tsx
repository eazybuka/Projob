import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";
import { FaVideo } from 'react-icons/fa6';
import {Link, useNavigate} from "react-router-dom";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {Input} from "@/components/ui/input.tsx";
import {Button} from "@/components/ui/button.tsx";

function UploadWorkProofPage(){

    const navigate = useNavigate();

    return(
         <div className={'py-4'}>
             <div>
                 <Breadcrumb>
                     <BreadcrumbList>
                         <BreadcrumbItem>
                             <BreadcrumbLink href="/service-provider/service-verification/select-services">Service Verification</BreadcrumbLink>
                         </BreadcrumbItem>
                         <BreadcrumbSeparator />
                         <BreadcrumbItem>
                             <BreadcrumbLink href="/service-provider/service-verification/select-services">Select Service</BreadcrumbLink>
                         </BreadcrumbItem>
                         <BreadcrumbSeparator />
                         <BreadcrumbItem>
                             <BreadcrumbPage>Upload Work Proof</BreadcrumbPage>
                         </BreadcrumbItem>
                     </BreadcrumbList>
                 </Breadcrumb>
             </div>



           <Header Title={'Upload Work Proof'}/>

             <div className={'flex lg:flex-row justify-between items-start w-full flex-col gap-3'}>
                 <div className={'flex-2 '}>
                     <p className={'text-start'}>
                         Lorem ipsum dolor sit amet, consectetur adipiscing elit. Cras diam ex, posuere sed ultrices at, posuere eget magna. Nullam non tortor a tortor ullamcorper euismod. Sed hendrerit interdum condimentum. Quisque sit amet bibendum eros. Duis metus tellus, porttitor id aliquet eget, pretium et nunc. Donec sed congue ligula. Fusce elementum id massa vitae tempor. Curabitur et augue at lectus aliquet euismod. Sed iaculis augue in ante fringilla aliquam. Etiam at feugiat justo, interdum aliquet metus.
                     </p>
                 </div>
                 
                 <div className={'flex flex-row   flex-1 items-center justify-start gap-3'}>
                                       <Link to={'/'} className={'text-[#E6C34F]'} >Watch Sample</Link>

                     <FaVideo/>

                 </div>
             </div>


             {/*upload proof card*/}
             <div className={'py-10'}>
                 <Card className={'lg:max-w-[50%] '}>
                     <CardContent className={'flex flex-col gap-2'}>
                         <h1 className={'text-lg text-start'}>Service Name</h1>
                         <p className={'text-md text-start'}> Lorem ipsum dolor sit amet, consectetur adipiscing elit. Cras diam ex, posuere sed ultrices at, posuere eget magna. Nullam non tortor a tortor ullamcorper euismod. Sed hendrerit interdum condimentum.</p>

                         <div className={'py-4 w-ful'}>
                             <Input placeholder={'Enter Video URL...'}/>
                         </div>
<div className={' flex justify-start'}>
    <Button className={'bg-[#E6C34F] '}>Submit Video</Button>

</div>
                     </CardContent>

                 </Card>
             </div>

             {/*continue button*/}
             <div className={'flex justify-start lg:max-w-[30%] py-4 w-full'}>
                 <Button className={'bg-[#E6C34F] px-15 py-5 w-full'} onClick={()=> navigate(('/service-provider/service-details'))}>Continue</Button>
             </div>
         </div>
     )
}


export default  UploadWorkProofPage;