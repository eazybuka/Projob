import {Header} from "@/components/ui/header.tsx";
import {Input} from "@/components/ui/input.tsx";
import {FaX} from "react-icons/fa6";
import {FaSearch} from "react-icons/fa";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {useNavigate} from "react-router-dom";

function CoursesPage() {
    const navigate = useNavigate()
    return(
        <div>
            <Header leftSide={
                <>
                    <Input placeholder={'Search..'} rightIcon={<FaX size={10}/>} leftIcon={<FaSearch size={15}/>}/>
                </>
            } EnableProfile/>


            <Header leftSide={<p className={'text-xl'}>Courses</p>} rightSide={<>
                <Select>
                    <SelectTrigger className="lg:w-[280px] w-full">
                        <SelectValue placeholder="---All Courses---"  />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="passport">All Courses</SelectItem>
                        <SelectItem value="drivers_license">Single Service</SelectItem>
                        <SelectItem value="national_id">Multiple Service</SelectItem>
                    </SelectContent>
                </Select>
            </>}/>

            <div className={'grid lg:grid-cols-3 gap-8 md:grid-cols-2 grid-cols-1 pt-5'}>
                {[1,2,3,4,5,6,7].map(()=>(
                    <Card className={'p-0 cursor-pointer'} onClick={()=> navigate('/courses/id')} >
                        <CardContent className={'p-0'}>
                            <div>
                                <img src={'https://placehold.co/343x130'} alt={'img'} className={'w-full rounded-t-xl'}/>
                            </div>

                            <div className={'p-4 space-y-3 text-start text-small'}>
                                <p>Course Title</p>
                                <p>Course Category</p>
                                <p>Course Provider</p>
                                <p>Price</p>
                            </div>
                        </CardContent>
                    </Card>
                ))}

            </div>
        </div>
    )
}

export default CoursesPage;