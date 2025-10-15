import type {HeaderProps} from "../../../interfaces/interfaces.ts";



function Header({ leftSide, rightSide, leftStyle , rightStyle }: HeaderProps) {
    return (
        <div className={'flex lg:flex-row items-center justify-between w-full  py-3   text-gray-800 text-lg flex-col gap-3'}>
            <div className={` ${leftStyle}`}>{leftSide}</div>
            <div className={`flex items-center gap-2 ${rightStyle}`}>
                {rightSide}
            </div>
        </div>
    )
}

export { Header };