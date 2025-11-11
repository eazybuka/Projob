import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaSearch} from "react-icons/fa";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import {Label} from "@/components/ui/label.tsx";
import {Button} from "@/components/ui/button.tsx";

function PaymentSummary (){
    return (
       <div>
           <Header leftSide={
               <>
                   <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>} className={''}/>
               </>} EnableProfile/>

           <div className={'pb-3'}>
               <Breadcrumb>
                   <BreadcrumbList>
                       <BreadcrumbItem>
                           <BreadcrumbLink href="/services">Service</BreadcrumbLink>
                       </BreadcrumbItem>
                       <BreadcrumbSeparator />
                       <BreadcrumbItem>
                           <BreadcrumbPage>Summary</BreadcrumbPage>
                       </BreadcrumbItem>
                   </BreadcrumbList>
               </Breadcrumb>
           </div>


           <div className={'flex flex-col gap-2 items-start pt-4'}>
               <h1 className={'text-xl font-bold '}>Service Name</h1>
               <p className={'text-sm text-black/100'}>Price : ₦ 7000</p>
               <p className={'text-sm text-black/100'}>Duration: 3hrs</p>
           </div>
<div className={'w-[35%]'}>
           <div className={'pt-4'}>
               <Label className={'pb-2'}>Promo Code</Label>

               <Input
                   className="bg-background  w-full"
                   placeholder={'Input Promo Code'}
               />
           </div>

    <div>
        <p className={'text-start pt-7'}>
            orem ipsum dolor sit amet,  consectetur adipiscing elit.<br/> Pellentesque auctor blandit massa. <br/> Duis libero massa, mattis ut
        </p>
    </div>

    {/*payment summary*/}
    <p className={'pt-8 text-start'}>Payment Summary</p>
    <div className={'flex items-center justify-between pt-4 text-start text-sm'}>
        <div>
            <p>Pellentesque</p>
            <p>dipiscing</p>
            <p>Pellentesque</p>

            <p className={'pt-3'}>Total Amount</p>
        </div>
        <div>
            <p>dipiscing</p>
            <p> Pellentesque</p>
            <p>Pellentesque</p>

            <p className={'pt-3'}>₦10,000</p>

        </div>
    </div>

    <Button className={'text-white bg-[#FFDB58] my-10 w-full'} onClick={()=> navigate('/services/payment-summary')}>Proceed To Checkout</Button>

</div>
       </div>
    )
}

export default PaymentSummary;