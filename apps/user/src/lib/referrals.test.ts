import { describe, expect, it } from "vitest";
import { nextMilestone, type ReferralSummary } from "./referrals";

const terms = (milestones: { friends: number; bonus: number }[]) => ({ milestones } as ReferralSummary["terms"]);

describe("nextMilestone", () => {
    it("is the first step above the friends rewarded so far", () => {
        const t = terms([{ friends: 3, bonus: 1000 }, { friends: 10, bonus: 5000 }]);
        expect(nextMilestone({ rewarded: 0, terms: t })).toEqual({ friends: 3, bonus: 1000 });
        expect(nextMilestone({ rewarded: 3, terms: t })).toEqual({ friends: 10, bonus: 5000 });
    });

    it("is null once every step is reached, or when there are none", () => {
        expect(nextMilestone({ rewarded: 10, terms: terms([{ friends: 10, bonus: 5000 }]) })).toBeNull();
        expect(nextMilestone({ rewarded: 0, terms: terms([]) })).toBeNull();
    });
});
