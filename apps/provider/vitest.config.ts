import path from "path";
import { defineConfig } from "vitest/config";

// Pure-logic tests only (no DOM yet). Kept apart from vite.config.ts so the
// PWA plugin isn't loaded for tests.
export default defineConfig({
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },
    test: {
        environment: "node",
        include: ["src/**/*.test.{ts,tsx}"],
    },
});
