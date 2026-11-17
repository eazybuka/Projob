import { describe, expect, it } from "vitest";
import { lifetimeSpending } from "./spending";

// BUG-061: "Total Spending" is purchases by wallet and card, less refunds; top-ups don't count.
describe("lifetimeSpending", () => {
    it("adds wallet and card purchases and leaves out top-ups", () => {
        expect(lifetimeSpending({ totalSpending: 10000 }, [
            { purpose: "ticket", amount: 5644, status: "success" },
            { purpose: "wallet_topup", amount: 20000, status: "success" },
        ])).toBe(15644);
    });
    it("takes off a refund to the card and a refund to the wallet", () => {
        expect(lifetimeSpending({ totalSpending: 10000, totalRefunded: 2500 }, [
            { purpose: "ticket", amount: 5644, refundedAmountKobo: 564400 },
            { paymentType: "consultation", amountKobo: 400000 },
        ])).toBe(10000 - 2500 + 0 + 4000);
    });
    it("is zero without a wallet or payments, and never negative", () => {
        expect(lifetimeSpending(undefined, [])).toBe(0);
        expect(lifetimeSpending({ totalSpending: 0, totalRefunded: 300 }, [])).toBe(0);
    });
});
