/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
    /** reCAPTCHA v3 site key (public) for Firebase App Check. */
    readonly VITE_RECAPTCHA_SITE_KEY?: string;
    /** Optional fixed App Check debug token for localhost (registered in the Firebase console). */
    readonly VITE_APPCHECK_DEBUG_TOKEN?: string;
    /** The user app's origin, for links to a provider's public profile. */
    readonly VITE_USER_APP_URL?: string;
}
