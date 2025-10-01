import {Header} from "@/components/ui/header.tsx";
import {Card, CardContent} from "@/components/ui/card.tsx";
import {Button} from "@/components/ui/button.tsx";
import {DataTable} from "@/components/ui/table.tsx";
import {SampleWalletData} from "@/lib/data.ts";
import { useWalletColumns} from "@/lib/table/columns.tsx";
import {useNavigate} from "react-router-dom";

function WalletPage() {
    const navigate = useNavigate()
    return (
        <div className={''}>
           <Header Title={'Wallet'}/>
            <div className={'flex md:items-center gap-5 md:justify-start flex-col md:flex-row '}>
<Card>
    <CardContent className={'flex flex-col gap-4 items-start md:pr-40'}>
        <p className={'text-xs'}>Main Wallet</p>
        <p className={'text-xl font-semibold'}>₦800,000</p>
    </CardContent>
</Card>


                <Card>
                    <CardContent className={'flex flex-col gap-4 items-start md:pr-40'}>
                        <p className={'text-xs'}>Referral Wallet</p>
                        <p className={'text-xl font-semibold'}>₦9,000</p>
                    </CardContent>
                </Card>
            </div>

            <div className={'flex items-center gap-4 mt-8  md:w-[50%]'}>
                <Button className={'border border-[#FFDB58] text-[#FFDB58] flex-1'} variant={'outline'} onClick={()=> navigate('move-funds')}>Move Funds</Button>
                <Button variant={'outline'} className={'border border-[#FFDB58] text-[#FFDB58] flex-1'}   onClick={()=> navigate('withdraw-funds')}>Withdraw</Button>
                <Button variant={'ghost'} className={' bg-[#FFDB58] text-white flex-1'} onClick={()=>navigate('topup-wallet')}>Top Up</Button>
            </div>


            {/*transactions*/}
            <div className={'mt-20'}>
                <h1 className={'text-center mb-8'}>Transactions</h1>
                <div>
                    <DataTable
                        data={SampleWalletData}
                        columns={useWalletColumns()}
                        searchPlaceholder="Search consultations, or status..."
                        pageSize={5}
                        className="mb-8 w-full"
                    />
                </div>
            </div>
        </div>
    )
}

export default WalletPage