import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { getAuth } from 'firebase/auth';
import { initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';
import { getMessaging } from 'firebase/messaging';
import { getAnalytics } from 'firebase/analytics';

const firebaseConfig = {
    apiKey: "AIzaSyDRS7voZsZ8BlR-trdDtY2OGIVERS6kitI",
    // Production sets this to the app's own domain, which proxies /__/auth/*
    // to Firebase (vercel.json), so Google redirects work on Safari and iOS.
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "eazybuka-v2.firebaseapp.com",
    projectId: "eazybuka-v2",
    storageBucket: "eazybuka-v2.firebasestorage.app",
    messagingSenderId: "379283063792",
    appId: "1:379283063792:web:6338fb0d0433ef2c141335",
    measurementId: "G-H5KT4854XK"
};

// Initialize Firebase
const app = initializeApp(firebaseConfig);

// App Check: proves requests come from this app. Localhost can't pass reCAPTCHA, so dev uses a
// debug token (printed in the browser console on first run; register it once in Firebase
// console → App Check → Apps → ⋮ → Manage debug tokens). Without a site key App Check is skipped,
// which only works while the backend is in monitor mode. Must run before the services below.
const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
if (typeof window !== 'undefined' && recaptchaSiteKey) {
    if (import.meta.env.DEV) {
        (self as unknown as { FIREBASE_APPCHECK_DEBUG_TOKEN?: string | boolean }).FIREBASE_APPCHECK_DEBUG_TOKEN =
            import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
    }
    initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
    });
} else if (typeof window !== 'undefined') {
    console.warn('App Check is off: VITE_RECAPTCHA_SITE_KEY is not set');
}

// Initialize services
export const auth = getAuth(app);

// Enable persistent local cache for offline support
// persistentLocalCache caches all Firestore reads and queues writes automatically
// persistentMultipleTabManager coordinates cache across tabs to prevent conflicts
let firestoreDb;
try {
  firestoreDb = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() })
  });
} catch (e) {
  // If Firestore is already initialized (e.g. during HMR), fall back to getFirestore
  firestoreDb = getFirestore(app);
}
export const db = firestoreDb;

export const storage = getStorage(app);
export const messaging = getMessaging(app);
export const functions = getFunctions(app, 'us-central1');

// Analytics enabled for PWA events
if (typeof window !== 'undefined') {
    getAnalytics(app);
}

export const firebaseApp = app;
export default app;
