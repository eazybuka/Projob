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
    const [error, setError] = useState('');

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
            setError('');


            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
                throw new Error('Camera not supported on this device');
            }

            const constraints = {
                video: {
                    facingMode: { ideal: 'environment' }, // Prefer back camera but allow front
                    width: { ideal: 1280, min: 640 },
                    height: { ideal: 720, min: 480 },
                    frameRate: { ideal: 30, min: 15 }
                }
            };

            const stream = await navigator.mediaDevices.getUserMedia(constraints);

            if (videoRef.current) {
                videoRef.current.srcObject = stream;

                await new Promise((resolve) => {
                    if (videoRef.current) {
                        videoRef.current.onloadedmetadata = () => resolve(void 0);
                    }
                });

                if (readerRef.current && videoRef.current) {
                    readerRef.current.decodeFromVideoDevice(
                        null,
                        videoRef.current,
                        (result, scanError) => {
                            if (result) {
                                const code = result.getText();
                                if (code && code.trim()) {
                                    handleBarcodeScanned(code);
                                }
                            }
                            if (scanError && !scanError.message.includes('No MultiFormat Readers')) {
                                console.warn('Scan error:', scanError);
                            }
                        }
                    );
                }

                toast.success('Scanner started successfully!');
            }

        } catch (err: any) {
            console.error('Scanner failed:', err);
            setIsScanning(false);

            let errorMessage = 'Failed to start scanner';

            if (err.name === 'NotAllowedError') {
                errorMessage = 'Camera permission denied. Please allow camera access in your browser settings.';
            } else if (err.name === 'NotFoundError') {
                errorMessage = 'No camera found on this device.';
            } else if (err.name === 'NotSupportedError') {
                errorMessage = 'Camera not supported on this device.';
            } else if (err.name === 'OverconstrainedError') {
                errorMessage = 'Camera constraints not supported. Trying with basic settings...';
                tryBasicScanning();
                return;
            }

            setError(errorMessage);
            toast.error(errorMessage);
        }
    };

    const tryBasicScanning = async () => {
        try {
            const basicConstraints = {
                video: {
                    facingMode: 'environment' // Just request back camera
                }
            };

            const stream = await navigator.mediaDevices.getUserMedia(basicConstraints);

            if (videoRef.current) {
                videoRef.current.srcObject = stream;

                if (readerRef.current) {
                    readerRef.current.decodeFromVideoDevice(
                        null,
                        videoRef.current,
                        (result) => {
                            if (result) {
                                const code = result.getText();
                                if (code && code.trim()) {
                                    handleBarcodeScanned(code);
                                }
                            }
                        }
                    );
                }

                toast.success('Scanner started with basic settings!');
                setError('');
            }

        } catch (fallbackErr: any) {
            console.error('Fallback scanner also failed:', fallbackErr);
            setError('Camera access failed. Please check browser permissions.');
            toast.error('Unable to access camera');
            setIsScanning(false);
        }
    };

    const stopScanning = () => {
        if (readerRef.current) {
            readerRef.current.reset();
        }

        if (videoRef.current && videoRef.current.srcObject) {
            const stream = videoRef.current.srcObject as MediaStream;
            stream.getTracks().forEach(track => {
                track.stop();
                console.log('Stopped track:', track.kind);
            });
            videoRef.current.srcObject = null;
        }

        setIsScanning(false);
        setError('');
    };

    const handleBarcodeScanned = (code: string) => {
        setCounter(prev => prev + 1);
        setLastScanned(code);
        toast.success('Guest checked in successfully!');
        console.log('Barcode scanned:', code);
    };

    useEffect(() => {
        const checkCameraSupport = async () => {
            if (!navigator.mediaDevices) {
                setError('Camera not supported on this browser');
                return;
            }

            try {
                const permissions = await navigator.permissions.query({ name: 'camera' as PermissionName });
                console.log('Camera permission status:', permissions.state);
            } catch (err:any) {
                console.log('Permission query not supported');
            }
        };

        checkCameraSupport();
    }, []);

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

                    {/* ✅ Error display */}
                    {error && (
                        <div className="mb-4 p-3 bg-red-100 border border-red-300 rounded-lg text-red-700 text-sm">
                            {error}
                        </div>
                    )}

                    <video
                        ref={videoRef}
                        className="w-full max-w-md mx-auto bg-black rounded-lg"
                        style={{ aspectRatio: '4/3' }}
                        autoPlay
                        playsInline
                        muted
                        webkit-playsinline="true" // ✅ Important for iPhone
                    />

                    <div className="flex justify-center mt-4">
                        <Button
                            onClick={isScanning ? stopScanning : startScanning}
                            className="px-6 py-2 bg-[#FFDB58] text-white rounded-lg hover:bg-[#E6C450]"
                            disabled={!!error && error.includes('not supported')}
                        >
                            {isScanning ? 'Stop Scanner' : 'Start Scanner'}
                        </Button>
                    </div>

                    {/* ✅ iPhone specific instructions */}
                    <div className="mt-4 text-xs text-gray-600 text-center">
                        <p>📱 On iPhone: Make sure to allow camera access when prompted</p>
                        <p>🌐 Use Safari or Chrome for best compatibility</p>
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