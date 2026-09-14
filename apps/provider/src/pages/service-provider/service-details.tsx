import {Card, CardContent} from "@/components/ui/card.tsx";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList, BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Header} from "@/components/ui/header.tsx";

function serviceDetailsPage () {
    return (
        <div className={'w-full py-4'}>
            <div>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/service-provider/service-verification/select-services">Service Verification</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />

                        <BreadcrumbItem>
                            <BreadcrumbPage>Service Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <div className={'w-full py-2'}>
                <Header Title={'Service Details'}/>

            </div>


            <Card className={'text-md  lg:max-w-[45%]'}>
                <CardContent className={''}>
<div className={'flex flex-col gap-2 justify-start'}>
    {/*image*/}
    <div className={'overflow-hidden '}>
        <img src={'https://placehold.co/534x200'} alt="img" className={'object-cover w-full h-full'}/>
    </div>

    <div className={'flex flex-col gap-4 pt-5 justify-start'}>
        <h2 className={'text-lg text-start'}>Service Name</h2>
        <p className={'text-start text-sm'}>Ratings (4.9)</p>
        <p className={'text-start text-sm'}>Duration: 3 hrs</p>

    </div>


    <div className={'flex flex-col gap-1 pt-5 justify-start'}>
       <h3 className={'text-lg text-start'}>About The Service</h3>
        <p className={'text-start text-sm'}>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Cras diam ex, posuere sed ultrices at, posuere eget magna. Nullam non tortor a tortor ullamcorper euismod. Sed hendrerit interdum condimentum. Quisque sit amet bibendum eros. Duis metus tellus, porttitor id aliquet eget, pretium et nunc. Donec sed congue ligula. Fusce elementum id massa vitae tempor. Curabitur et augue at lectus aliquet euismod. Sed iaculis augue in ante fringilla aliquam.</p>
    </div>
</div>
                </CardContent>
            </Card>
        </div>
    )
}

export default  serviceDetailsPage;