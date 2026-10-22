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
