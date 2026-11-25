import { describe, expect, it, vi } from "vitest";
import { DEFAULT_RETURN_SETTINGS_VIEW as s } from "@easybuka/shared";

vi.mock("@/config/firebase", () => ({ db: {} }));
const { returnsPromise } = await import("./return-settings");

describe("the product page's returns line", () => {
    it("promises the admin's window, with change of mind for returnable items", () => {
        const line = returnsPromise({ categoryId: "cat_tools" }, s);
        expect(line?.title).toBe("7-day returns.");
        expect(line?.body).toMatch(/Changed your mind/);
    });

    it("promises faults only for non-returnable items, categories, or with change of mind off", () => {
        expect(returnsPromise({ returnable: false }, s)?.body).not.toMatch(/Changed your mind/);
        expect(returnsPromise({ categoryId: "cat_food" }, { ...s, nonReturnableCategoryIds: ["cat_food"] })?.body).not.toMatch(/Changed your mind/);
        expect(returnsPromise({}, { ...s, changeOfMindAllowed: false })?.body).not.toMatch(/Changed your mind/);
    });

    it("says nothing when returns are off", () => {
        expect(returnsPromise({}, { ...s, windowDays: 0 })).toBeNull();
    });
});
