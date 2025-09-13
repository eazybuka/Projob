import { useState, useRef, useEffect } from 'react';
import { BrowserMultiFormatReader } from '@zxing/library';
import { toast } from "sonner";
import {
    Breadcrumb,
    BreadcrumbItem,
    BreadcrumbLink,
    BreadcrumbList,
    BreadcrumbPage,
    BreadcrumbSeparator
} from "@/components/ui/breadcrumb.tsx";
import { Header } from "@/components/ui/header.tsx";
import { AiFillNotification } from "react-icons/ai";
import { Button } from "@/components/ui/button.tsx";

function CheckInGuestPage() {
    const [isScanning, setIsScanning] = useState(false);
    const [counter, setCounter] = useState(0);
    const [lastScanned, setLastScanned] = useState('');

    const videoRef = useRef<HTMLVideoElement>(null);
    const readerRef = useRef<BrowserMultiFormatReader | null>(null);

    useEffect(() => {
        readerRef.current = new BrowserMultiFormatReader();

        return () => {
            if (readerRef.current) {
                readerRef.current.reset();
            }
        };
    }, []);

    const startScanning = async () => {
        try {
            setIsScanning(true);

            if (readerRef.current && videoRef.current) {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: 'environment' }
                });
                videoRef.current.srcObject = stream;

                readerRef.current.decodeFromVideoDevice(
                    null,
                    videoRef.current,
                    (result, error) => {
                        if (result) {
                            const code = result.getText();
                            if (code && code.trim()) {
                                handleBarcodeScanned(code);
                            }
                        }
                        if (error && error.name !== 'NotFoundException') {
                            console.warn('Scan error:', error);
                        }
                    }
                );
            }

        } catch (err) {
            console.error('Scanner failed:', err);
            setIsScanning(false);
            toast.error('Failed to start scanner');
        }
    };

    const stopScanning = () => {
        if (readerRef.current) {
            readerRef.current.reset();
        }

        // Stop video stream
        if (videoRef.current && videoRef.current.srcObject) {
            const stream = videoRef.current.srcObject as MediaStream;
            stream.getTracks().forEach(track => track.stop());
            videoRef.current.srcObject = null;
        }

        setIsScanning(false);
    };

    const handleBarcodeScanned = (code: string) => {
        setCounter(prev => prev + 1);
        setLastScanned(code);
        toast.success('Guest checked in successfully!');
        console.log('Barcode scanned:', code);
    };

    return (
        <div>
            <div className={'py-3'}>
                <Breadcrumb>
                    <BreadcrumbList>
                        <BreadcrumbItem>
                            <BreadcrumbLink href="/events">Events</BreadcrumbLink>
                        </BreadcrumbItem>
                        <BreadcrumbSeparator />
                        <BreadcrumbItem>
                            <BreadcrumbPage>Event Details</BreadcrumbPage>
                        </BreadcrumbItem>
                    </BreadcrumbList>
                </Breadcrumb>
            </div>

            <Header Title={'CheckIn Guests'} />

            <div className="py-6 w-full flex flex-col lg:flex-row justify-between lg:items-start ">
                {/* Scanner */}
                <div className="mb-6">
                    <h1 className={'pb-2 text-start text-sm'}>Use Scanner to scan Guests BarCode</h1>
                    <video
                        ref={videoRef}
                        className="w-full max-w-md mx-auto bg-black rounded-lg"
                        style={{ aspectRatio: '4/3' }}
                        autoPlay
                        playsInline
                        muted
                    />

                    <div className="flex justify-center mt-4">
                        <Button
                            onClick={isScanning ? stopScanning : startScanning}
                            className="px-6 py-2 bg-[#FFDB58] text-white rounded-lg hover:bg-[#E6C450]"
                        >
                            {isScanning ? 'Stop Scanner' : 'Start Scanner'}
                        </Button>
                    </div>
                </div>

                {/* Counter Card */}
                <div className="bg-white rounded-lg shadow-md p-6 text-center">
                    <h2 className="text-lg font-semibold text-gray-800 mb-2">Guest Count</h2>
                    <div className="text-4xl font-bold text-[#CCAB46]">{counter}</div>
                    {lastScanned && (
                        <p className="text-sm text-gray-500 mt-2">Last: {lastScanned}</p>
                    )}
                </div>
            </div>

            <div className={'flex items-center gap-3'}>
                <AiFillNotification />
                <p className={'text-start text-sm'}>
                    Once a barcode have been scanned,<br />
                    a success message is shown and counter increases.
                </p>
            </div>
        </div>
    );
}

export default CheckInGuestPage;