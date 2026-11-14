// Read-only database checks for the journeys, through firebase-admin and your gcloud sign-in
// (same as functions/scripts/admin-app.cjs). Journeys act through the apps; this only verifies.
import admin from "firebase-admin";

const project = process.env.E2E_MODE === "staging" ? "eazybuka-staging" : "eazybuka-v2";

let alt: admin.firestore.Firestore | undefined;

export function db(): admin.firestore.Firestore {
  // E2E_ALT_TOKEN=1: get the access token from www.googleapis.com when oauth2.googleapis.com is
  // unreachable from this network (seen 2026-11-14). Same gcloud sign-in, different token URL.
  if (process.env.E2E_ALT_TOKEN === "1") return (alt ??= altFirestore());
  if (!admin.apps.length) {
    process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
    admin.initializeApp({ projectId: project });
  }
  return admin.firestore();
}

function altFirestore(): admin.firestore.Firestore {
  /* eslint-disable @typescript-eslint/no-require-imports */
  const { readFileSync } = require("fs");
  const { homedir } = require("os");
  const { Firestore } = require("@google-cloud/firestore");
  const { UserRefreshClient } = require("google-gax/node_modules/google-auth-library");
  const adc = JSON.parse(readFileSync(`${homedir()}/.config/gcloud/application_default_credentials.json`, "utf8"));
  const authClient = new UserRefreshClient({
    clientId: adc.client_id, clientSecret: adc.client_secret, refreshToken: adc.refresh_token,
    endpoints: { oauth2TokenUrl: "https://www.googleapis.com/oauth2/v4/token" },
  });
  authClient.quotaProjectId = project;
  return new Firestore({ projectId: project, authClient });
}

/** Poll until `read` returns a truthy value (Cloud Functions and triggers take a moment). */
export async function eventually<T>(read: () => Promise<T | null | undefined | false>, what: string, timeoutMs = 45_000): Promise<T> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value) return value as T;
    if (Date.now() > until) throw new Error(`Timed out waiting for: ${what}`);
    await new Promise((r) => setTimeout(r, 1500));
  }
}
