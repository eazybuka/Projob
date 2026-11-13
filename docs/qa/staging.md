# Staging environment

A separate Firebase project, **`eazybuka-staging`**, for testing with fake data and Paystack **test** keys, so nothing touches real users or real money. Production (`eazybuka-v2`) is unchanged: the apps only use staging when built or run in staging mode.

Console: https://console.firebase.google.com/project/eazybuka-staging/overview

## What's already set up (2026-11-13)

| Item | State |
|---|---|
| Firebase project `eazybuka-staging` (owner: eazybuka@gmail.com) | Created |
| Web apps: EazyBuka User / Provider / Admin (staging) | Registered; their public config is in `apps/*/.env.staging` |
| Firestore `(default)` database, `nam5` (same region as production) | Created |
| Firestore rules and indexes | Deployed from this repo |
| Firestore and Storage APIs | Enabled |
| `.firebaserc` aliases | `staging` → eazybuka-staging, `production` → eazybuka-v2 (`default` stays production) |
| Apps read Firebase settings from `VITE_FIREBASE_*` | Done. When unset, every value falls back to production, so production builds are unchanged (checked: production builds contain only `eazybuka-v2`, staging builds only `eazybuka-staging`) |

## What you need to do (console, about 15 minutes)

1. **Upgrade to the Blaze plan.** Console → ⚙️ → *Usage and billing* → *Modify plan* → Blaze. Cloud Functions and the Storage bucket need it. Set a **budget alert** (e.g. ₦5,000/month) while you're there. Staging traffic is tiny.
2. **Create the Storage bucket.** Console → *Storage* → *Get started*, location `nam5` / US multi-region (same as production). Then:
   ```
   firebase deploy --only storage --project staging
   ```
3. **Turn on sign-in methods.** Console → *Authentication* → *Sign-in method*: enable **Email/Password** and **Google**. Under *Settings → Authorized domains*, add `localhost` (it's there by default) and your staging web address if you host staging builds (e.g. a Vercel preview domain).
4. **Push notifications key.** Console → ⚙️ *Project settings* → *Cloud Messaging* → *Web Push certificates* → *Generate key pair*. Paste the public key into `VITE_FIREBASE_VAPID_KEY` in all three `apps/*/.env.staging` files.
5. **Function secrets for staging** (each asks you to paste the value):
   ```
   firebase functions:secrets:set PAYSTACK_SECRET_KEY --project staging   # Paystack TEST secret key (sk_test_…), never the live one
   firebase functions:secrets:set EMAIL_PASSWORD --project staging        # the SMTP password (or a separate test mailbox)
   firebase functions:secrets:set STREAM_API_KEY --project staging        # a separate Stream app is best
   firebase functions:secrets:set STREAM_API_SECRET --project staging
   ```
   Termii (`TERMII_API_KEY`, `TERMII_BASE_URL`, `TERMII_SENDER_ID`) is optional: without it only phone verification in provider KYC fails, and real SMS cost money.
6. **Function settings for staging.** Create `functions/.env.eazybuka-staging` (git-ignored) with your staging web address, so Paystack sends people back to staging after paying (localhost is always allowed):
   ```
   APP_URL=https://<your-staging-user-app-domain>
   ALLOWED_ORIGINS=https://<staging-user-domain>,https://<staging-provider-domain>
   PROVIDER_APP_URL=https://<staging-provider-domain>
   ```
7. **Deploy the functions to staging:**
   ```
   npm run deploy:staging      # = firebase deploy --project staging --only firestore,storage,functions
   ```
   If a secret from step 5 is missing, deploy only the functions that don't need it (`--only functions:<name>,…`).
8. **Paystack test webhook.** Paystack dashboard → *Settings → API Keys & Webhooks* → switch to **Test Mode** → *Test Webhook URL*:
   `https://us-central1-eazybuka-staging.cloudfunctions.net/paystackWebhook` (copy the exact URL the deploy prints).
9. **Make yourself an admin on staging:**
   ```
   node functions/scripts/grant-admin.cjs --project eazybuka-staging you@example.com
   ```
   You have to sign up in a staging app first. Staging accounts are separate from production ones.

## Using it

```
npm run dev:user:staging        # user app on localhost, talking to eazybuka-staging
npm run dev:provider:staging
npm run dev:admin:staging
npm run build:staging --workspace=user   # a staging build (dist/) to host on a preview domain
```

Plain `npm run dev` / `npm run build` still use **production**.

## Reference data

Staging starts empty. The seed scripts work against staging with `--project` (once PR #79, which moves them to `scripts/admin-app.cjs`, is merged):
```
node functions/scripts/seed-geo-regions.cjs --project eazybuka-staging
```
⚠️ **Without `--project` they write to production** (the `.firebaserc` default). Always pass it for staging.

## Rules of the road

- Paystack **test** keys only on staging; live keys only on production.
- Never copy production user data into staging.
- Admin claims, sign-ins and data are separate per project.
