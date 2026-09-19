import {

    Dialog,
    DialogPanel,
    DialogTitle,
    DialogBackdrop,
} from "@headlessui/react";


export default function CustomModal({
    isOpen,
    setIsOpen,
    children,
    title,
    showBtn,
    btn,

}) {
    // let [isOpen, setIsOpen] = useState(false);

    // function open() {
    //     setIsOpen(true);
    // }

    function close() {
        setIsOpen(false);
    }

    return (
        <>
            {/* <Button
                onClick={open}
                className=""
            >
                view details
            </Button> */}

            <Dialog
                open={isOpen}
                as="div"
                className="relative z-10 focus:outline-none"
                onClose={close}
            >
                <DialogBackdrop className="fixed inset-0 bg-black/80" />
                <div className="fixed inset-0 z-10 w-screen overflow-y-auto">
                    <div className="flex min-h-full items-center justify-center p-4">
                        <DialogPanel
                            transition
                            className="w-full max-w-md rounded-xl bg-white/5 p-4 md:p-6 backdrop-blur-2xl duration-200 ease-out data-[closed]:transform-[scale(95%)] data-[closed]:opacity-0"
                        >
                            <DialogTitle
                                as="h3"
                                className="text-base/7 font-medium text-white"
                            >
                                {title}
                            </DialogTitle>
                            <div className="mt-2 text-sm/6 text-white/50">
                                {children}
                            </div>
                            {showBtn && btn}
                        </DialogPanel>
                    </div>
                </div>
            </Dialog>
        </>
    );
}
