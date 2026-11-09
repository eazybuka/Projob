import { describe, expect, it } from "vitest";
import { featureEnvKey, isFeatureEnabled, LAUNCH_FEATURES } from "@easybuka/shared";

describe("launch feature flags", () => {
    it("ships services switched off for the first launch", () => {
        expect(LAUNCH_FEATURES.services).toBe(false);
        expect(isFeatureEnabled("services")).toBe(false);
        expect(isFeatureEnabled("services", {})).toBe(false);
    });

    it("maps a flag to its VITE_FEATURE_ env var", () => {
        expect(featureEnvKey("services")).toBe("VITE_FEATURE_SERVICES");
    });

    it("lets the env switch a flag on or off", () => {
        expect(isFeatureEnabled("services", { VITE_FEATURE_SERVICES: "true" })).toBe(true);
        expect(isFeatureEnabled("services", { VITE_FEATURE_SERVICES: true })).toBe(true);
        expect(isFeatureEnabled("services", { VITE_FEATURE_SERVICES: "false" })).toBe(false);
    });

    it("ignores values that aren't a clear true/false", () => {
        expect(isFeatureEnabled("services", { VITE_FEATURE_SERVICES: "yes" })).toBe(false);
        expect(isFeatureEnabled("services", { VITE_FEATURE_SERVICES: "" })).toBe(false);
    });
});
