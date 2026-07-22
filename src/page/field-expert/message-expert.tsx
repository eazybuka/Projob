import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaSearch} from "react-icons/fa";
import {Button} from "@/components/ui/button.tsx";
import {Card , CardContent, CardAction} from "@/components/ui/card.tsx";
import {useNavigate} from "react-router-dom";
function MessageExpertPage() {
    const navigate = useNavigate()
    return(
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>}/>
                </>

            } EnableProfile/>

            <Header leftSide={<p>Upcoming Consultation by 2:00pm</p>} rightSide={
                <>
                    <Button variant={'outline'} className={' border-[#FFDB58] text-[#FFDB58] border-2 lg:px-10 py-4 px-5'} onClick={()=> navigate('/bookings/message-client')}>Message Client</Button>
                    <Button  className={'bg-[#FFDB58] text-white border-2 lg:px-10 py-4 px-5'} onClick={()=> navigate('/bookings/message-client')}>Call Client</Button>
                </>
            }/>

            <p className={'lg:text-2xl text-xl font-bold text-start py-2'}>59 min:08 secs left</p>

            <div className={'lg:w-[40%]'}>
                <Card >
                    <CardContent className={'flex flex-col gap-3 items-start w-full'}>

                        <p>Consultation Name</p>
                        <p className={'text-sm'}>Virtual</p>
                        <div className={'flex items-center justify-between text-sm w-full'}>
                            <p>08/02/2025</p>
                            <p>5:00 PM</p>
                        </div>
                        <p className={'text-sm'}>1 hour</p>
                    </CardContent>
                    <CardAction className={'flex items-start px-5'}>
                        <Button className={'bg-[#FFDB58] px-15'}>Join Now</Button>
                    </CardAction>
                </Card>
            </div>
        </div>
    )
}

export default MessageExpertPage;