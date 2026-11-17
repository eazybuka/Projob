import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';
import { browserLocalPersistence, browserSessionPersistence, getAuth, indexedDBLocalPersistence, initializeAuth, type Auth } from 'firebase/auth';
import { initializeFirestore, getFirestore, persistentLocalCache, persistentMultipleTabManager } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';
import { getMessaging } from 'firebase/messaging';
import { getAnalytics } from 'firebase/analytics';

const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDRS7voZsZ8BlR-trdDtY2OGIVERS6kitI",
    // Production sets this to the app's own domain, which proxies /__/auth/*
    // to Firebase (vercel.json), so Google redirects work on Safari and iOS.
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "eazybuka-v2.firebaseapp.com",
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "eazybuka-v2",
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "eazybuka-v2.firebasestorage.app",
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "379283063792",
    appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:379283063792:web:6338fb0d0433ef2c141335",
    // Production analytics only for the production project: a staging build (another
    // VITE_FIREBASE_PROJECT_ID) without its own measurement id sends none.
    measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || (import.meta.env.VITE_FIREBASE_PROJECT_ID ? undefined : "G-H5KT4854XK")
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
// Auth without the popup/redirect helper. getAuth() includes it, and on mobile browsers Firebase
// loads it (apis.google.com plus an iframe) before it reports who's signed in, so every page
// waited ~1.3 s on slow 4G for something only "Continue with Google" uses. lib/google-auth passes
// browserPopupRedirectResolver to those calls instead (PERF-01). Same persistence as getAuth().
function createAuth(): Auth {
    try {
        return initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] });
    } catch {
        return getAuth(app); // already initialised (dev hot reload)
    }
}
export const auth = createAuth();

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
// Only when there's a measurement id (staging has none, so it sends no analytics).
if (typeof window !== 'undefined' && firebaseConfig.measurementId) {
    getAnalytics(app);
}

export const firebaseApp = app;
export default app;
