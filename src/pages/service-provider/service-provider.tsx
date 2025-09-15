import {Header} from "@/components/ui/header.tsx";
import {Button} from "@/components/ui/button.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {useNavigate} from "react-router-dom";
import {useState} from "react";
function ServiceProviderPage() {



const navigate = useNavigate();
const [isClicked , setIsClicked] = useState<boolean>(false)

    return (
        <div className={'w-full '}>
<Header Title={"Services"}  Buttons={
    <Button className={'bg-[#E6C34F] px-6 py-5'} onClick={
        ()=>{
            navigate('/service-provider/service-verification/select-services')
        }
    }>Verify Now</Button>
}/>

            <div className={' grid lg:grid-cols-4 md:grid-cols-3 grid-cols-1 gap-3 '}>
                {/*1st card*/}
                <Card >
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Verified Services</h1>
                        <p className={'text-2xl text-start'}>12</p>
                    </CardContent>

                </Card>

                {/*2nd card*/}
                <Card >
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Amount Earned</h1>
                        <p className={'text-2xl text-start'}>₦300,000</p>
                    </CardContent>

                </Card>

                {/*3rd card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Upcoming Bookings</h1>
                        <p className={'text-2xl text-start'}>4</p>
                    </CardContent>

                </Card>

                {/*3rd card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Completed Bookings</h1>
                        <p className={'text-2xl text-start'}>90</p>
                    </CardContent>

                </Card>
            </div>

            {/*second section */}
            <div className={'w-full flex lg:flex-row flex-col gap-2 justify-between items-start py-10'}>
                {/*pending books*/}
                <div className={' w-full flex-2'}>
                    <h1 className={'text-md text-start pb-4'}>Incoming Bookings</h1>
                    <div className={'flex flex-col gap-2'}>
                    <Card className={''}>
                        <CardContent className={'flex flex-col gap-2'}>
                            {/*top content*/}
                            <div className={'flex flex-row items-start justify-between'}>
<div className={'flex flex-row items-center gap-3'}>
    <div className={'rounded-full overflow-hidden '}>
        <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
    </div>

    <div className={'flex flex-col gap-2 items-start'}>
        <p> Clients Name</p>
        <p>Services Required</p>
        <p>08/02/2025</p>

    </div>

</div>
                                
                                <div className={'flex-col flex  items-end gap-10'}>
                                    <p>10:00 mins</p>
                                    <p> 5:00 pm</p>

                                </div>
                            </div>
                            
                            <div className={'flex flex-row justify-between items-center gap-2'}>
                                { !isClicked ? (<>
                                    <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'}> {'Decline'} </Button>
                                    <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'} onClick={()=> {
                                        setIsClicked(true)

                                    }}>{'Accept'}</Button></>)

:

                                     (<>
                                        <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'} onClick={()=> navigate('/bookings/services/83021')}> {'Track Order'} </Button>
                                    <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'} onClick={()=> navigate('/bookings/services/83021')}>{'View Details'}</Button>
                                        </>
                            )
                                }


                            </div>
                        </CardContent>

                    </Card>


                    </div>
                </div>


                {/*upcoming bookings*/}
                <div className={' flex-1 w-full'}>
                    <div className={'flex items-center justify-between'}>
                        <h1 className={'text-md text-start  pt-6 lg:pt-0'}>Upcoming Bookings</h1>
                <Button variant={'link'} className={'text-[#E6C34F]'} onClick={()=>navigate('/bookings')}>View all</Button>
                    </div>

                <div className={'flex flex-col gap-3 w-full'} >

                    <Card className={'text-md '}>
                        <CardContent className={''}>
                            <div className={'flex flex-row items-center gap-3'}>
                                {/*image*/}
                                <div className={'rounded-full overflow-hidden '}>
                                    <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                </div>

                                {/*content*/}
                                <div className={'flex flex-col items-start gap-2 text-md flex-1'}>
                                    <p>Client's Name</p>
                                    <p>Service Required</p>
                                    <p>10:00 mins</p>
                                    <div className={'flex flex-row justify-between w-full'}>
                                        <p>08/02/2025</p>
                                        <p>5:00 PM</p>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>


                    <Card className={'text-md '}>
                        <CardContent className={''}>
                            <div className={'flex flex-row items-center gap-3'}>
                                {/*image*/}
                                <div className={'rounded-full overflow-hidden '}>
                                    <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                </div>

                                {/*content*/}
                                <div className={'flex flex-col items-start gap-2 text-md flex-1'}>
                                    <p>Client's Name</p>
                                    <p>Service Required</p>
                                    <p>10:00 mins</p>
                                    <div className={'flex flex-row justify-between w-full'}>
                                        <p>08/02/2025</p>
                                        <p>5:00 PM</p>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>

                    <Card className={'text-md '}>
                        <CardContent className={''}>
                            <div className={'flex flex-row items-center gap-3'}>
                                {/*image*/}
                                <div className={'rounded-full overflow-hidden '}>
                                    <img src={'https://placehold.co/40x40'} alt={'img'} className={'object-contain'}/>
                                </div>

                                {/*content*/}
                                <div className={'flex flex-col items-start gap-2 text-md flex-1'}>
                                    <p>Client's Name</p>
                                    <p>Service Required</p>
                                    <p>10:00 mins</p>
                                    <div className={'flex flex-row justify-between w-full'}>
                                        <p>08/02/2025</p>
                                        <p>5:00 PM</p>
                                    </div>
                                </div>
                            </div>
                        </CardContent>
                    </Card>


                </div>
                </div>
            </div>
        </div>
    )
}

export default ServiceProviderPage;