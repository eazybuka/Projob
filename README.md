# EazyBuka Monorepo

Turborepo housing both EazyBuka apps for the `eazybuka-v2` Firebase project.

```
apps/
  provider/   Provider / field-expert app (was the "client" repo)
  user/       Customer-facing app (was the "user" repo)
packages/     Shared code (types, Stream call contract, firebase config)
functions/    Single Cloud Functions package + Firebase config (consolidated)
```

## Commands

```bash
npm install          # install all workspaces
npm run dev          # turbo run dev (all apps)
npm run build        # turbo run build
npm run lint         # turbo run lint
```

Both apps are Vite + React 19 + Firebase, npm workspaces orchestrated by Turborepo.


Setting the webhook URL

Paystack signs each webhook with the secret key of the mode it came from (test or live). So each mode must point at a Firebase project whose PAYSTACK_SECRET_KEY is that mode's key.

1. Deploy: run firebase deploy --only functions. The output prints a URL for paystackWebhook; you can also find it in the Firebase console under Functions. For your project it should be https://us-central1-eazybuka-v2.cloudfunctions.net/paystackWebhook, but copy whatever the deploy prints.
2. Open the settings: in the Paystack dashboard, go to Settings → API Keys & Webhooks.
3. Live mode: switch the toggle at the top to Live Mode, paste the URL into Live Webhook URL, and save.
4. Test mode: switch to Test Mode and put a staging project's webhook URL in Test Webhook URL. That staging project must use your test secret key. If you don't have a staging project, leave this blank: test-mode events sent to the live function will be rejected because the signatures won't match.
5. Check it works: make one small real payment, then open the paystack_events collection in Firestore. A new document with status: "processed" means the webhook arrived, passed the signature check and fulfilled the payment.

These steps are in the doc too.