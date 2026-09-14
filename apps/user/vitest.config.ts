import path from "path";
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

// Dedicated Vitest config. We intentionally do NOT pull in the PWA plugin from
// vite.config.ts here; tests don't need a service worker, and leaving it out
// keeps the jsdom run fast and free of build-only concerns.
export default defineConfig({
    plugins: [react()],
    resolve: {
        alias: {
            "@": path.resolve(__dirname, "./src"),
        },
    },
    test: {
        environment: "jsdom",
        globals: true,
        setupFiles: ["./src/test/setup.ts"],
        // Only our own colocated tests; never the functions package or node_modules.
        include: ["src/**/*.test.{ts,tsx}"],
    },
});
