import { useEffect, useRef, useState } from "react";
import Webcam from "react-webcam";
import { Camera, Trash2, RotateCcw, AlertCircle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

export interface CapturedPhoto {
  blob: Blob;
  timestamp: number;
  deviceSource: "mobile" | "web";
  location: { latitude: number; longitude: number } | null;
  sequenceNumber: number;
}

interface PhotoCaptureModalProps {
  isOpen: boolean;
  isProvider?: boolean;
  onPhotosCapture: (photos: CapturedPhoto[]) => Promise<void>;
  onClose: () => void;
}

export const PhotoCaptureModal = ({
  isOpen,
  isProvider = false,
  onPhotosCapture,
  onClose,
}: PhotoCaptureModalProps) => {
  const webcamRef = useRef<Webcam>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [photos, setPhotos] = useState<CapturedPhoto[]>([]);
  const [permissionDeniedCount, setPermissionDeniedCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [geolocationDenied, setGeolocationDenied] = useState(false);

  const handleWebcamReady = () => {
    setCameraActive(true);
    setPermissionDeniedCount(0);
  };

  const handleWebcamError = (err: any) => {
    if (err?.name === "NotAllowedError" || err?.name === "PermissionDeniedError" || err?.message?.includes("Permission denied")) {
      const newCount = permissionDeniedCount + 1;
      setPermissionDeniedCount(newCount);

      if (newCount >= 2) {
        toast.error("Camera access blocked. Please enable camera in device settings.", {
          duration: 5000,
        });
      } else {
        toast.error("Camera permission required to capture evidence photos.", {
          action: {
            label: "Retry",
            onClick: () => {
              setCameraActive(false);
              setTimeout(() => setCameraActive(true), 500);
            },
          },
        });
      }
    } else if (err?.name === "NotFoundError") {
      toast.error("No camera device found. Please check your device.");
    } else {
      toast.error("Could not access camera: " + (err?.message || "Unknown error"));
    }
    setCameraActive(false);
  };

  const detectDeviceSource = (): "mobile" | "web" => {
    const ua = navigator.userAgent.toLowerCase();
    const isMobile =
      /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/.test(ua);
    return isMobile ? "mobile" : "web";
  };

  const getGeolocation = (): Promise<{ latitude: number; longitude: number } | null> => {
    return new Promise((resolve) => {
      if (!navigator.geolocation || geolocationDenied) {
        resolve(null);
        return;
      }

      const timeout = setTimeout(() => {
        resolve(null);
      }, 5000);

      navigator.geolocation.getCurrentPosition(
        (position) => {
          clearTimeout(timeout);
          resolve({
            latitude: position.coords.latitude,
            longitude: position.coords.longitude,
          });
        },
        (error) => {
          clearTimeout(timeout);
          if (error.code === error.PERMISSION_DENIED) {
            setGeolocationDenied(true);
          }
          resolve(null);
        },
      );
    });
  };

  const capturePhoto = async () => {
    if (!cameraActive || !webcamRef.current) {
      toast.error("Camera not ready. Please wait a moment and try again.");
      return;
    }

    try {
      setLoading(true);

      const screenshot = webcamRef.current.getScreenshot();
      if (!screenshot) {
        toast.error("Failed to capture photo. Please try again.");
        return;
      }

      const location = await getGeolocation();
      const response = await fetch(screenshot);
      const blob = await response.blob();

      const newPhoto: CapturedPhoto = {
        blob,
        timestamp: Date.now(),
        deviceSource: detectDeviceSource(),
        location,
        sequenceNumber: photos.length + 1,
      };

      setPhotos([...photos, newPhoto]);
      toast.success(`Photo captured (${newPhoto.sequenceNumber})`);
    } catch (err) {
      toast.error("Error capturing photo: " + (err instanceof Error ? err.message : "Unknown error"));
    } finally {
      setLoading(false);
    }
  };

  const deletePhoto = (index: number) => {
    const newPhotos = photos.filter((_, i) => i !== index);
    setPhotos(newPhotos);
    toast.success("Photo deleted");
  };

  const handleSubmit = async () => {
    if (photos.length === 0) {
      toast.error("Please capture at least one photo before proceeding.");
      return;
    }

    try {
      setLoading(true);
      await onPhotosCapture(photos);

      setPhotos([]);
      setCameraActive(false);
      onClose();
    } catch (err) {
      toast.error("Error uploading photos: " + (err instanceof Error ? err.message : "Unknown error"));
    } finally {
      setLoading(false);
    }
  };

  const handleOpenChange = (open: boolean) => {
    if (!open && photos.length === 0) {
      onClose();
    } else if (!open) {
      toast.error("Please complete photo capture before closing.");
    }
  };

  const photoRole = isProvider ? "service completion" : "approval";

  return (
    <Dialog open={isOpen} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-2xl max-h-screen overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">
            <Camera className="inline mr-2 text-emerald-600" size={24} />
            Evidence Photo Capture
          </DialogTitle>
          <DialogDescription>
            Capture at least one photo for service {photoRole}. Photos are essential to prevent disputes.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {permissionDeniedCount >= 2 ? (
            <div className="bg-red-50 border border-red-200 rounded-3xl p-4">
              <div className="flex items-start gap-3">
                <AlertCircle className="text-red-600 mt-0.5 flex-shrink-0" size={20} />
                <div>
                  <p className="font-medium text-red-900">Camera access required</p>
                  <p className="text-sm text-red-700 mt-1">
                    Please enable camera access in your device settings to continue.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3 border-red-300 text-red-700 hover:bg-red-100"
                    onClick={() => {
                      setPermissionDeniedCount(0);
                    }}
                  >
                    Try again
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="relative bg-black rounded-3xl overflow-hidden aspect-video flex items-center justify-center">
                {isOpen && (
                  <Webcam
                    ref={webcamRef}
                    audio={false}
                    screenshotFormat="image/jpeg"
                    videoConstraints={{
                      facingMode: "environment",
                      width: { ideal: 1280 },
                      height: { ideal: 720 },
                    }}
                    onUserMedia={handleWebcamReady}
                    onUserMediaError={handleWebcamError}
                    className="w-full h-full object-cover"
                  />
                )}
                {!cameraActive && (
                  <div className="absolute inset-0 bg-gradient-to-br from-emerald-50 to-green-50 flex flex-col items-center justify-center">
                    <Camera className="text-emerald-600 mb-3" size={48} />
                    <p className="text-emerald-900 font-medium">Requesting camera access...</p>
                    <p className="text-sm text-emerald-700 mt-1">Please allow camera permissions</p>
                  </div>
                )}
              </div>
              <canvas ref={canvasRef} style={{ display: "none" }} />

              {cameraActive && (
                <div className="flex gap-2 justify-center">
                  <Button
                    onClick={capturePhoto}
                    disabled={loading}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white rounded-full px-8"
                  >
                    <Camera size={18} className="mr-2" />
                    Capture Photo {photos.length > 0 && `(${photos.length})`}
                  </Button>
                  {photos.length > 0 && (
                    <Button
                      onClick={() => {
                        setPhotos([]);
                      }}
                      variant="outline"
                      className="border-emerald-300 text-emerald-700 hover:bg-emerald-50 rounded-full px-8"
                    >
                      <RotateCcw size={18} className="mr-2" />
                      Start over
                    </Button>
                  )}
                </div>
              )}
            </>
          )}

          {photos.length > 0 && (
            <div className="bg-emerald-50 rounded-3xl p-4 border border-emerald-200">
              <p className="text-sm font-medium text-emerald-900 mb-3">Captured photos ({photos.length}):</p>
              <div className="grid grid-cols-3 gap-2">
                {photos.map((photo, idx) => (
                  <div key={idx} className="relative group">
                    <img
                      src={URL.createObjectURL(photo.blob)}
                      alt={`Photo ${idx + 1}`}
                      className="w-full h-20 object-cover rounded-lg"
                    />
                    <div className="absolute top-0 right-0 bg-emerald-600 text-white text-xs px-1.5 py-0.5 rounded-bl">
                      {idx + 1}
                    </div>
                    <button
                      onClick={() => deletePhoto(idx)}
                      className="absolute top-0 left-0 bg-red-600 text-white p-1 rounded-br opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
              {geolocationDenied && (
                <p className="text-xs text-amber-700 mt-2">Note: Location permission denied; photos captured without geolocation.</p>
              )}
            </div>
          )}

          <div className="flex gap-3 justify-end pt-4 border-t border-emerald-200">
            <Button
              variant="outline"
              onClick={onClose}
              disabled={loading || photos.length > 0}
              className="border-emerald-300 text-emerald-700 hover:bg-emerald-50"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSubmit}
              disabled={loading || photos.length === 0 || permissionDeniedCount >= 2}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {loading ? (
                <>
                  <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2" />
                  Uploading...
                </>
              ) : (
                <>
                  <CheckCircle2 size={18} className="mr-2" />
                  Complete with photos
                </>
              )}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};
