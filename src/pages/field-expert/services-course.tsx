import {Header} from "@/components/ui/header.tsx";
import {Link} from "react-router-dom";
import {Card, CardContent} from "@/components/ui/card.tsx";

function ServicesCourse() {
    const id = '9840294ihsfbdjba049wu4ijbv'
    return(
        <div>
            <Header Title={"Services"}  />
<div className={'flex flex-col gap-8 items-start'}>
    <div>
        <p className={'text-xl text-start font-bold my-4'}>
            Service Name
        </p>
        <Link to={`/field-experts/course-details/${id}`}>
            <Card className={'text-md  '}>
                <CardContent className={''}>
                    <div className={'flex flex-col gap-2 justify-start'}>
                        {/*image*/}
                        <div className={'overflow-hidden '}>
                            <img src={'https://placehold.co/534x200'} alt="img" className={'object-cover w-full h-full'}/>
                        </div>

                        <div className={'flex flex-col gap-6 pt-5 justify-start'}>
                            <h2 className={'text-lg text-start'}>Course Title</h2>
                            <p className={'text-start text-sm'}>Course Category</p>
                            <p className={'text-start text-sm'}>1,899 sold</p>
                            <p className={'text-start text-sm'}>Price</p>

                        </div>



                    </div>
                </CardContent>
            </Card>
        </Link>
    </div>

    <div>
        <p className={'text-xl text-start font-bold my-4'}>
            Service Name
        </p>
        <Link to={`/field-experts/course-details/${id}`}>
            <Card className={'text-md  '}>
                <CardContent className={''}>
                    <div className={'flex flex-col gap-2 justify-start'}>
                        {/*image*/}
                        <div className={'overflow-hidden '}>
                            <img src={'https://placehold.co/534x200'} alt="img" className={'object-cover w-full h-full'}/>
                        </div>

                        <div className={'flex flex-col gap-6 pt-5 justify-start'}>
                            <h2 className={'text-lg text-start'}>Course Title</h2>
                            <p className={'text-start text-sm'}>Course Category</p>
                            <p className={'text-start text-sm'}>1,899 sold</p>
                            <p className={'text-start text-sm'}>Price</p>

                        </div>



                    </div>
                </CardContent>
            </Card>
        </Link>
    </div>

</div>
        </div>
    )
}

export default ServicesCourse;