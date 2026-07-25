import "@testing-library/jest-dom/vitest";
import { afterEach, vi } from "vitest";
import { cleanup } from "@testing-library/react";

// Unmount React trees and reset mock state between tests so one test can't leak
// listeners or mock return values into the next.
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});
