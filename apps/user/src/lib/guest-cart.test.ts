import { afterEach, describe, expect, it } from "vitest";
import { installMemoryLocalStorage } from "@/test/memory-storage";
import { addGuestItem, clearGuestCart, loadGuestCart, saveGuestCart, toCartInput } from "@/lib/guest-cart";

let n = 0;
const nextId = () => `guest-${++n}`;
const product = { type: "product" as const, productId: "p1", productTitle: "Shea butter", price: 2500, quantity: 1 };

installMemoryLocalStorage();

describe("guest cart", () => {
    afterEach(() => clearGuestCart());

    it("adds a new line, then adds to its quantity for the same product and variant", () => {
        const first = addGuestItem([], product, nextId);
        expect(first.outcome).toBe("added");
        const again = addGuestItem(first.items, { ...product, quantity: 2 }, nextId);
        expect(again.outcome).toBe("incremented");
        expect(again.items).toHaveLength(1);
        expect(again.items[0].quantity).toBe(3);

        const variant = addGuestItem(again.items, { ...product, variantId: "500ml" }, nextId);
        expect(variant.items).toHaveLength(2);
    });

    it("refuses a course that's already in the cart", () => {
        const course = { type: "course" as const, courseId: "c1", price: 10000 };
        const first = addGuestItem([], course, nextId);
        expect(addGuestItem(first.items, course, nextId).outcome).toBe("duplicate");
    });

    it("survives a reload and strips guest-only fields before moving to the account", () => {
        const { items } = addGuestItem([], product, nextId);
        saveGuestCart(items);
        const loaded = loadGuestCart();
        expect(loaded).toHaveLength(1);
        const input = toCartInput(loaded[0]);
        expect(input).not.toHaveProperty("id");
        expect(input).not.toHaveProperty("userId");
        expect(input.productId).toBe("p1");
        clearGuestCart();
        expect(loadGuestCart()).toEqual([]);
    });
});
