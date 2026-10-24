# Prompt: Google sign-in/up uses a redirect on phones and tablets

## Goal

The owner: "for the sign in and sign up for the google sing or sing up we need to use redirest for
mobile and ipadds insteadof pop ups u can use pos uos for desktop but for mobile use redirect cause
i noticed some of theis users vroswers block popups".

Covers both apps: `apps/user` and `apps/provider`, sign-in and sign-up.

Today: user sign-in tries a popup and falls back to `signInWithRedirect` when it's blocked (and,
oddly, when the user just closes it). User sign-up, provider sign-in and provider sign-up are
popup only.

## The catch: redirects on Safari

Both apps use `authDomain: "eazybuka-v2.firebaseapp.com"` but are served from `*.vercel.app`.
Safari (every browser on iPhone and iPad), Firefox and Chrome 115+ block the cross-site storage
`signInWithRedirect` depends on, so the user comes back from Google not signed in. Firebase's fix
(docs: "Best practices for using signInWithRedirect on browsers that block third-party storage",
option 3) is to proxy `/__/auth/*` through the app's own domain and set `authDomain` to it.

So redirects are only used where they work: on a phone or tablet **and** when `authDomain` is the
page's own host. Until the proxy is switched on, phones keep today's popup (with the blocked-popup
fallback), so nothing gets worse at any step of the rollout.

## Changes (same in both apps)

### 1. `src/lib/google-auth.ts` (new, named exports)
- `shouldRedirectForGoogle()`: true on phones and tablets (UA match for Android/iPhone/iPad/iPod/
  Mobile, plus iPadOS, which reports "Macintosh" with `maxTouchPoints > 1`) and only when
  `auth.config.authDomain === location.host`.
- `signInWithGoogle(returnTo?)`: redirect when the above is true; otherwise popup, falling back to
  a redirect only on `auth/popup-blocked`. Returns the `User` for a popup, or `null` when the page is
  leaving for Google. Stores `returnTo` in `sessionStorage` before a redirect (router state doesn't
  survive the round trip).
- `takeGoogleRedirectResult()`: `getRedirectResult(auth)`, then clears the stored `returnTo`.
- `peekGoogleReturnTo()`: reads the stored `returnTo` without clearing it.

### 2. `src/config/firebase.ts`
- `authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "eazybuka-v2.firebaseapp.com"`.

### 3. `vercel.json`
- Rewrite `/__/auth/:path*` → `https://eazybuka-v2.firebaseapp.com/__/auth/:path*`, before the SPA
  catch-all.
- The security headers rule (`X-Frame-Options: DENY`, `frame-ancestors 'none'`) skips `/__/auth/`,
  since the SDK loads `/__/auth/iframe` in an iframe from `authDomain`.

### 4. Sign-in pages
- `handleGoogleSignIn` calls `signInWithGoogle(from)`; a `null` result means "redirecting", so leave
  the loading message up. Closing the popup is a cancel, not a redirect.
- User app: the existing `getRedirectResult` effect uses `takeGoogleRedirectResult()`. `from` is
  `useState(() => state.from || peekGoogleReturnTo() || "/dashboard")` so it survives the redirect
  and later re-renders (the permissions step navigates later).
- Provider app: add the same redirect-result effect calling `processProviderPostLogin`.

### 5. Sign-up pages
- Move the "Google profile → delete temp user → onboarding screen" body into
  `applyGoogleProfile(user)`, called from both the popup result and a mount effect on
  `takeGoogleRedirectResult()`.
- User app: `from` uses the same `useState` initialiser as sign-in.

## Rollout (owner, after merge)
1. Google Cloud Console → APIs & Services → Credentials → the Web OAuth client → add authorized
   redirect URIs `https://projob-user.vercel.app/__/auth/handler` and the provider app's
   `https://<provider domain>/__/auth/handler`.
2. Vercel, each project, **Production** env: `VITE_FIREBASE_AUTH_DOMAIN` = that app's domain
   (`projob-user.vercel.app`, provider domain). Redeploy.
Steps 1 before 2: setting the env var first would break Google sign-in everywhere.

## Out of scope
- Localhost: `authDomain` stays `firebaseapp.com`, so dev always uses popups.
- Preview deployments keep popups (no env var there).

## Checks
- `npm run build` in both apps; lint the touched files.
- Desktop: Google sign-in/up still opens a popup; closing it cancels quietly.
- Before rollout, phone: still popup (no change).
- After rollout, iPhone Safari and Android Chrome: full-page redirect to Google and back, signed
  in (sign-in) or on the onboarding screen (sign-up). From `/promote/join` → lands on `/promote`.
