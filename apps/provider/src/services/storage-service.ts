import { ref, uploadBytes, getDownloadURL } from "firebase/storage";
import { storage } from "@/config/firebase";
import type { CapturedPhoto } from "@/components/modals/photo-capture-modal";

export interface PhotoWithUrl extends CapturedPhoto {
  url: string;
}

const PHOTO_UPLOAD_TIMEOUT_MS = 30000;
const PHOTO_MAX_SIZE_BYTES = 10485760; // 10 MB

export const uploadPhotosToStorage = async (
  orderId: string,
  userId: string,
  isProvider: boolean,
  photos: CapturedPhoto[],
): Promise<PhotoWithUrl[]> => {
  const uploadedPhotos: PhotoWithUrl[] = [];

  for (let i = 0; i < photos.length; i++) {
    const photo = photos[i];

    if (photo.blob.size > PHOTO_MAX_SIZE_BYTES) {
      throw new Error(
        `Photo ${i + 1} exceeds maximum size of 10 MB (${(photo.blob.size / 1024 / 1024).toFixed(2)} MB).`,
      );
    }

    try {
      const uploadPromise = uploadPhotoWithTimeout(
        orderId,
        userId,
        isProvider,
        photo,
        i + 1,
      );

      const url = await uploadPromise;
      uploadedPhotos.push({
        ...photo,
        url,
      });
    } catch (err) {
      throw new Error(
        `Failed to upload photo ${i + 1} of ${photos.length}: ${
          err instanceof Error ? err.message : "Unknown error"
        }`,
      );
    }
  }

  return uploadedPhotos;
};

const uploadPhotoWithTimeout = async (
  orderId: string,
  userId: string,
  isProvider: boolean,
  photo: CapturedPhoto,
  photoNumber: number,
): Promise<string> => {
  const userType = isProvider ? "provider" : "user";
  const timestamp = Date.now();
  const path = `orders/${orderId}/${userType}/${userId}/${timestamp}-${photoNumber}.jpg`;

  const photoRef = ref(storage, path);

  const uploadPromise = uploadBytes(photoRef, photo.blob, {
    contentType: "image/jpeg",
    customMetadata: {
      deviceSource: photo.deviceSource,
      captureTime: new Date(photo.timestamp).toISOString(),
      latitude: photo.location?.latitude?.toString() || "null",
      longitude: photo.location?.longitude?.toString() || "null",
      sequenceNumber: photo.sequenceNumber.toString(),
    },
  }).then(async (snapshot) => {
    const url = await getDownloadURL(snapshot.ref);
    return url;
  });

  return Promise.race([
    uploadPromise,
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error(`Photo upload timeout after ${PHOTO_UPLOAD_TIMEOUT_MS}ms`)),
        PHOTO_UPLOAD_TIMEOUT_MS,
      ),
    ),
  ]);
};

export const deletePhotoFromStorage = async (photoUrl: string): Promise<void> => {
  try {
    const photoRef = ref(storage, photoUrl);
    // Note: Firebase SDK v9+ does not have a delete method exposed for direct URL deletion.
    // Use a Cloud Function for deletion (functions/deleteOrderPhotos) or the Firebase Console.
    console.warn("Direct photo deletion not implemented. Use Cloud Function or Firebase Console.");
  } catch (err) {
    throw new Error(
      `Failed to delete photo: ${err instanceof Error ? err.message : "Unknown error"}`,
    );
  }
};
