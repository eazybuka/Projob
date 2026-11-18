import { isFeatureEnabled, type FeatureKey } from "@easybuka/shared";

/** Launch flags for this app; `VITE_FEATURE_<KEY>` in the env overrides the shared default. */
export const featureEnabled = (key: FeatureKey): boolean => isFeatureEnabled(key, import.meta.env);

/** On-demand service providing (select services, service bookings). Paused for the first launch. */
export const SERVICES_ENABLED = featureEnabled("services");

/** "Refer & Earn": hidden until a referral reward exists (Phase 7). */
export const REFERRALS_ENABLED = featureEnabled("referrals");
