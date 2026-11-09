import type {HeaderProps} from "../../../interfaces/interfaces.ts";

// Page title row. The account menu lives once, in the dashboard top bar.
function Header({ leftSide, rightSide, leftStyle , rightStyle }: HeaderProps) {
    return (
        <div className={'flex lg:flex-row items-center justify-between w-full py-3 text-gray-800 text-lg flex-col gap-3'}>
            <div className={` ${leftStyle}`}>{leftSide}</div>
            <div className={`flex md:items-center justify-end gap-3 w-full ${rightStyle || ""}`}>
                {rightSide}
            </div>
        </div>
    )
}

export { Header };