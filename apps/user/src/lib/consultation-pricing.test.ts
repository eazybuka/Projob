import { describe, expect, it } from "vitest";
import { computeConsultationQuote } from "./consultation-pricing";

// Must equal what the server charges (computeConsultationQuote in functions/src/index.ts).
describe("computeConsultationQuote", () => {
    it("includes VAT and the 2.5% platform fee (BUG-040)", () => {
        expect(computeConsultationQuote(1, 2000)).toEqual({ subtotal: 2000, vat: 150, platformFee: 50, transportFee: 0, amount: 2200 });
        expect(computeConsultationQuote(1, 5000).amount).toBe(5500);
    });

    it("adds ₦5,000 transport for in-person sessions", () => {
        expect(computeConsultationQuote(2, 5000, true).amount).toBe(10000 + 750 + 250 + 5000);
    });

    it("rounds VAT and the fee to whole naira like the server", () => {
        expect(computeConsultationQuote(1, 1234)).toMatchObject({ vat: 93, platformFee: 31, amount: 1358 });
    });
});
