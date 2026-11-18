/**
 * Launch feature flags — features whose code ships but whose UI is dark until
 * they're switched on. Each app reads these through its own `src/lib/features.ts`,
 * which passes in `import.meta.env` so a deploy can flip one without a code change:
 * `VITE_FEATURE_<KEY>=true` (or `false`) overrides the default below.
 *
 * Turning a flag off hides entry points and redirects the routes; the pages, Cloud
 * Functions, rules and data stay untouched.
 */
export type FeatureKey = "services" | "referrals";

/** Defaults for the current release. */
export const LAUNCH_FEATURES: Record<FeatureKey, boolean> = {
    // On-demand service providers (book an artisan, provider matching).
    // Paused for the first market launch; returns in a later release.
    services: false,
    // "Refer & Earn": the share link works, but nothing rewards anyone yet, so it stays hidden
    // rather than promise a reward (your decision, Phase 7).
    referrals: false,
};

/** Env var that overrides a flag, e.g. `services` → `VITE_FEATURE_SERVICES`. */
export const featureEnvKey = (key: FeatureKey): string => `VITE_FEATURE_${key.toUpperCase()}`;

export function isFeatureEnabled(key: FeatureKey, env: Record<string, unknown> = {}): boolean {
    const override = env[featureEnvKey(key)];
    if (override === true || override === "true") return true;
    if (override === false || override === "false") return false;
    return LAUNCH_FEATURES[key];
}
