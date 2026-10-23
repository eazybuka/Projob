# Prompt: Firebase App Check (reCAPTCHA v3) on the user, provider and admin apps

## Goal

Make every Cloud Function call, Firestore read/write and Storage upload carry an App Check token
that proves it came from one of our three web apps, not from a script holding the (public) Firebase
API key. Payments Phase 6 (hardening) item; the backend half is already on `feat/payments-hardening`.

Console setup is done: App Check is registered for the three web apps with **reCAPTCHA v3**; the
reCAPTCHA **secret** key is in the Firebase console (never in code). The **site key** is public and
goes in each app's environment.

## Rollout (two stages, so nothing breaks while browsers update)

1. **Monitor mode (default).** Apps send tokens; the money callables accept calls without one but
   log `🛡️ App Check: … called without a valid token`. Watch Firebase console → App Check →
   metrics until nearly all requests are verified.
2. **Enforce.** Set Firestore `config/security.enforceAppCheck = true` (takes effect within a
   minute, no deploy). Money callables then refuse untokened calls with failed-precondition
   ("This request didn't come from the EazyBuka app. Please refresh the page and try again.").
   Firestore/Storage enforcement is a separate toggle in the App Check console; turn it on last,
   after the same metrics look clean for those products.

## 1. Backend (done, `functions/src/index.ts`)

`guardMoneyCall(request, action)` is the first line of the 23 money callables: it checks
`request.app` (set by Firebase when the App Check token is valid) against `config/security`
(cached 60s), then applies the rate limit.

## 2. Each app's Firebase setup file

- `apps/user/src/config/firebase.ts`
- `apps/provider/src/config/firebase.ts`
- `apps/admin/src/config/firebase.js`

Right after `const app = initializeApp(firebaseConfig);` and **before** any other service is
created (`getAuth`, Firestore, `getFunctions`…), so their first requests already carry a token:

```ts
import { initializeAppCheck, ReCaptchaV3Provider } from 'firebase/app-check';

// App Check: proves requests come from this app. Localhost can't pass reCAPTCHA, so dev uses a
// debug token (printed in the browser console on first run; register it once in Firebase
// console → App Check → Apps → ⋮ → Manage debug tokens). Without a site key App Check is skipped,
// which only works while the backend is in monitor mode.
const recaptchaSiteKey = import.meta.env.VITE_RECAPTCHA_SITE_KEY;
if (typeof window !== 'undefined' && recaptchaSiteKey) {
    if (import.meta.env.DEV) {
        (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = import.meta.env.VITE_APPCHECK_DEBUG_TOKEN || true;
    }
    initializeAppCheck(app, {
        provider: new ReCaptchaV3Provider(recaptchaSiteKey),
        isTokenAutoRefreshEnabled: true,
    });
} else if (typeof window !== 'undefined') {
    console.warn('App Check is off: VITE_RECAPTCHA_SITE_KEY is not set');
}
```

(Admin is JavaScript: drop the `as any`.)

Add `VITE_RECAPTCHA_SITE_KEY` (and optional `VITE_APPCHECK_DEBUG_TOKEN`) to each app's
`src/vite-env.d.ts` `ImportMetaEnv` where one exists.

## 3. Environment (done by the owner, not in git)

| Where | Variable | Value |
|---|---|---|
| Vercel: projob-user, projob-provider, admin (Production + Preview) | `VITE_RECAPTCHA_SITE_KEY` | the reCAPTCHA v3 **site** key for that domain |
| Local `apps/<app>/.env` | `VITE_RECAPTCHA_SITE_KEY` | same site key |
| Local `apps/<app>/.env` (optional) | `VITE_APPCHECK_DEBUG_TOKEN` | a debug token registered in the console, so it stays the same across browsers |

Vercel preview URLs are not in the reCAPTCHA domain list, so previews fail App Check; that's fine
in monitor mode, and once enforced, previews need a debug token or their domain added.

## Checks

- `npm run build` in each app; lint the three files.
- Local: open each app, confirm the console prints the App Check debug token on first run (or no
  warning once registered), and that a payment/wallet call still works.
- After deploy: App Check console metrics show verified requests for Cloud Functions; functions
  logs show the 🛡️ monitor-mode warning only for old/unregistered clients.
