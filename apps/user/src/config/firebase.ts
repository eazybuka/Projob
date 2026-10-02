import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';
import { getMessaging } from 'firebase/messaging';
import { getAnalytics } from 'firebase/analytics';

const firebaseConfig = {
    apiKey: "AIzaSyDRS7voZsZ8BlR-trdDtY2OGIVERS6kitI",
    authDomain: "eazybuka-v2.firebaseapp.com",
    projectId: "eazybuka-v2",
    storageBucket: "eazybuka-v2.firebasestorage.app",
    messagingSenderId: "379283063792",
    appId: "1:379283063792:web:6338fb0d0433ef2c141335",
    measurementId: "G-H5KT4854XK"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// Initialize services
export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const messaging = getMessaging(app);
export const functions = getFunctions(app, 'us-central1');

// Analytics enabled for PWA events
if (typeof window !== 'undefined') {
    getAnalytics(app);
}

export const firebaseApp = app;
export default app;
