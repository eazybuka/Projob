import {useState} from "react";
import {Button} from "@/components/ui/button.tsx";
import {Header} from "@/components/ui/header.tsx";
import {Link, useNavigate} from "react-router-dom";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {Calendar} from "@/components/ui/calendar.tsx";
function FieldExpertPage (){
    const navigate   = useNavigate()
    const id ='47687fdhgvj979'
    const [isClick , setIsClick] = useState<boolean>(false)
    const [date, setDate] = useState<Date | undefined>(new Date())
    return (

        <div className={'w-full'}>
            <Header Title={"Field Experts"}  Buttons={
                <Button className={'bg-[#E6C34F] px-6 py-5'} onClick={
                    ()=>{
                        navigate('/field-experts/service-verification')
                    }
                }>Verify Now</Button>
            }/>

            {/*card*/}
            <div className={' grid lg:grid-cols-5 md:grid-cols-3 grid-cols-1 gap-3 '}>
                {/*1st card*/}
                <Card >
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Consultation Services</h1>
                        <p className={'text-2xl text-start'}>12</p>
                    </CardContent>

                </Card>

                {/*2nd card*/}
                <Link to={'/field-experts/service-course'}>
                <Card  className={'h-full'}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Courses</h1>
                        <p className={'text-2xl text-start'}>3</p>
                    </CardContent>

                </Card>
                </Link>

                {/*3rd card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Amount Earned</h1>
                        <p className={'text-2xl text-start'}>₦300,000</p>
                    </CardContent>

                </Card>

                {/*4th card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Upcoming Consultations</h1>
                        <p className={'text-2xl text-start'}>4</p>
                    </CardContent>

                </Card>


                {/*5th card*/}
                <Card className={''}>
                    <CardContent className={'flex flex-col gap-2'}>
                        <h1 className={'text-xs text-start'}>Upcoming Exams</h1>
                        <p className={'text-2xl text-start'}>6</p>
                    </CardContent>

                </Card>
            </div>

            {/*second section */}
            <div className={'w-full flex lg:flex-row flex-col gap-2 justify-between items-start py-10'}>

                <div className={'flex flex-col gap-3  w-full flex-2'}>

                    {/*consultation*/}
                    <div>
                        <div className={'flex items-center justify-between pb-3'}>
                        <h1 className={' text-lg text-start'}>Consultation</h1>
                        <Button className={'bg-[#E6C34F] lg:px-6 lg:py-5'} onClick={()=> navigate('/field-experts/create-consultation')}>Add New Consult</Button>
                        </div>
                        <div className={'grid lg:grid-cols-2 grid-cols-1 gap-3'}>
                        <Link to={`/field-experts/consultation-details/${id}`}>
                        <Card className={'text-md'}>
                            <CardContent className={''}>
                                <div className={'flex flex-col gap-2 justify-start'}>
                                    {/*image*/}
                                    <div className={'overflow-hidden '}>
                                        <img src={'https://placehold.co/534x200'} alt="img" className={'object-cover w-full h-full'}/>
                                    </div>

                                    <div className={'flex flex-col gap-6 pt-5 justify-start'}>
                                        <h2 className={'text-lg text-start'}>Consultation Name</h2>
                                        <p className={'text-start text-sm'}>Price</p>
                                        <p className={'text-start text-sm'}>Online</p>
                                        <p className={'text-start text-sm'}>Duration</p>

                                    </div>

                                    <div className={'flex flex-row justify-between items-center gap-2 mt-2'}>
                                        { !isClick ? (<>
                                                <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'}> {'Decline'} </Button>
                                                <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'} onClick={()=> {
                                                    setIsClick(true)

                                                }}>{'Accept'}</Button></>)

                                            :

                                            (<>
                                                    <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'} > {'Join Now'} </Button>
                                                    <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'} onClick={()=> navigate('/bookings/consultations/83021')}>{'View Details'}</Button>
                                                </>
                                            )
                                        }

                                    </div>

                                </div>
                            </CardContent>
                        </Card>
                        </Link>

                        <Card className={'text-md'}>
                            <CardContent className={''}>
                                <div className={'flex flex-col gap-2 justify-start'}>
                                    {/*image*/}
                                    <div className={'overflow-hidden '}>
                                        <img src={'https://placehold.co/534x200'} alt="img" className={'object-cover w-full h-full'}/>
                                    </div>

                                    <div className={'flex flex-col gap-6 pt-5 justify-start'}>
                                        <h2 className={'text-lg text-start'}>Consultation Name</h2>
                                        <p className={'text-start text-sm'}>Price</p>
                                        <p className={'text-start text-sm'}>Online</p>
                                        <p className={'text-start text-sm'}>Duration</p>

                                    </div>


                                    <div className={'flex flex-row justify-between items-center gap-2 mt-2'}>
                                        { !isClick ? (<>
                                                <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'}> {'Decline'} </Button>
                                                <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'} onClick={()=> {
                                                    setIsClick(true)

                                                }}>{'Accept'}</Button></>)

                                            :

                                            (<>
                                                    <Button variant={'outline'} className={'border-[#E6C34F] border-1 text-[#E6C34F] flex-1'} > {'Join Now'} </Button>
                                                    <Button variant={'default'} className={'bg-[#E6C34F]  text-white flex-1'} onClick={()=> navigate('/bookings/consultations/83021')}>{'View Details'}</Button>
                                                </>
                                            )
                                        }

                                    </div>
                                </div>
                            </CardContent>
                        </Card>
                    </div>
                    </div>

                    {/*courses*/}
                    <div>
                        <div className={'flex flex-row items-center justify-between py-2'}>
                            <h1 className={'pb-3 text-lg text-start'}>Courses</h1>
<Button className={'bg-[#E6C34F] px-6 py-5'} onClick={()=> navigate('/field-experts/service-verification/upload-course')}>Add New Course</Button>
                        </div>

                            {/* Calendar */}
                            <div className="p-4 shadow-lg rounded-lg lg:w-[50%] md:self-end ">
                                <Calendar
                                    mode="single"
                                    selected={date}
                                    onSelect={setDate}
                                    className="rounded-md  [&_.rdp-day_selected]:bg-[#FFDB58] [&_.rdp-day_selected]:text-white [&_.rdp-day]:hover:bg-[#FFF4D6] w-full"
                                    captionLayout="dropdown"
                                />
                    </div>
                    </div>
                </div>




                {/*upcoming bookings*/}
                <div className={' flex-1 w-full'}>
                    <div className={'flex items-center justify-between pb-4 pt-6  lg:pt-0'}>
                        <h1 className={'text-md   '}>Upcoming Bookings</h1>
                     <Link to={'/'} className={'text-sm text-[#CCAB46]'}>View All</Link>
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

export default  FieldExpertPage
