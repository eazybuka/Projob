import type {HeaderProps} from "../../../interfaces/interfaces.ts";



function Header({ Title, Buttons }: HeaderProps) {
    return (
        <div className={'flex flex-row items-center justify-between w-full  py-3'}>
            <h1 className="lg:text-2xl font-semibold text-gray-800 text-lg">{Title}</h1>
            <div className="flex items-center gap-2">
                {Buttons && (Array.isArray(Buttons) ? Buttons.map((button, index) => (
                    <div key={index}>{button}</div>
                )) : Buttons)}
            </div>
        </div>
    )
}

export { Header };