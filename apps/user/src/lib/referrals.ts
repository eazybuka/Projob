// Invite rewards (spec 0009): what getMyReferralCode returns, and helpers for showing it.

export interface ReferralSummary {
    code: string;
    invited: number;
    rewarded: number;
    earned: number;
    milestonesPaid: number[];
    creditBalance: number;
    terms: {
        enabled: boolean;
        friendReward: number;
        inviterReward: number;
        minOrderAmount: number;
        maxRewardedFriends: number;
        maxCreditPercent: number;
        milestones: { friends: number; bonus: number }[];
    };
}

/** The next milestone not yet reached, or null when every one is. */
export function nextMilestone(summary: Pick<ReferralSummary, "rewarded" | "terms">) {
    return summary.terms.milestones.find((m) => m.friends > summary.rewarded) || null;
}
