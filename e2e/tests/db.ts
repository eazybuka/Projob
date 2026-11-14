// Read-only database checks for the journeys, through firebase-admin and your gcloud sign-in
// (same as functions/scripts/admin-app.cjs). Journeys act through the apps; this only verifies.
import admin from "firebase-admin";

const project = process.env.E2E_MODE === "staging" ? "eazybuka-staging" : "eazybuka-v2";

export function db(): admin.firestore.Firestore {
  if (!admin.apps.length) {
    process.env.GOOGLE_CLOUD_QUOTA_PROJECT = process.env.GOOGLE_CLOUD_QUOTA_PROJECT || project;
    admin.initializeApp({ projectId: project });
  }
  return admin.firestore();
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
