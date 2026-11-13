// Import the functions you need from the SDKs you need
import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";
// import { getAnalytics } from "firebase/analytics";
// TODO: Add SDKs for Firebase products that you want to use
// https://firebase.google.com/docs/web/setup#available-libraries

// Your web app's Firebase configuration
// For Firebase JS SDK v7.20.0 and later, measurementId is optional
const firebaseConfig = {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyDRS7voZsZ8BlR-trdDtY2OGIVERS6kitI",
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
if (typeof window !== "undefined" && recaptchaSiteKey) {
    if (import.meta.env.DEV) {
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
    }
    initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
    });
} else if (typeof window !== "undefined") {
    console.warn("App Check is off: VITE_RECAPTCHA_SITE_KEY is not set");
}

export const auth = getAuth(app);
export const db = getFirestore(app);
export const functions = getFunctions(app, "us-central1");
export default app;
// const analytics = getAnalytics(app);
