// Server-side launch switches, in platform_settings/features (admins edit it in the
// console; cached for a minute per instance). They mirror the apps' LAUNCH_FEATURES
// (@easybuka/shared), which only hide screens: without a server switch, a paused
// feature's callables still worked for anyone calling them directly (plan AC-07).
//
// Defaults match the first launch. To bring services back: set
// platform_settings/features.services = true AND VITE_FEATURE_SERVICES=true in the apps.

import * as admin from "firebase-admin";
import {HttpsError} from "firebase-functions/https";
import {cached} from "./cache.js";

export type ServerFeature = "services";

const DEFAULTS: Record<ServerFeature, boolean> = {
  services: false, // on-demand services (provider matching), paused for the first launch
};

/**
 * Whether a feature is switched on (platform_settings/features, else the launch default).
 * @param {ServerFeature} key The feature.
 * @return {Promise<boolean>} True when on.
 */
export async function featureOn(key: ServerFeature): Promise<boolean> {
  const raw = await cached("platform_settings/features", 60_000,
    async () => (await admin.firestore().collection("platform_settings").doc("features").get()).data() || {});
  return typeof raw[key] === "boolean" ? raw[key] : DEFAULTS[key];
}

/**
 * Refuse a call that starts something new in a paused feature.
 * @param {ServerFeature} key The feature.
 * @param {string} message What the caller is told.
 */
export async function requireFeature(key: ServerFeature, message: string): Promise<void> {
  if (!(await featureOn(key))) throw new HttpsError("failed-precondition", message);
}
