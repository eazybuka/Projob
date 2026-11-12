/**
 * Identity (KYC) verification — done once per account on the provider's
 * Verify page, reviewed by an admin, applied by the onVerificationReviewed
 * Cloud Function. An approved KYC:
 *   - sets users.verified, which gives marketplace listings the Verified badge;
 *   - is required before a field-expert application can go live.
 */
export type KycState = "none" | "pending" | "approved" | "rejected";

/** The KYC-related fields on users/{uid}. */
export interface KycFields {
    kycStatus?: string | null;
    kycRejectionNotes?: string | null;
    verified?: boolean;
}

/**
 * Where a user stands on KYC. Accounts verified before KYC existed have
 * `verified` but no `kycStatus`; they count as approved (the Cloud Function
 * uses the same rule).
 */
export function kycState(user: KycFields | null | undefined): KycState {
    if (!user) return "none";
    const status = user.kycStatus;
    if (status === "approved" || status === "pending" || status === "rejected") return status;
    return user.verified === true ? "approved" : "none";
}

/** Whether the user may start a field-expert application (KYC submitted or approved). */
export const canApplyAsExpert = (state: KycState): boolean => state === "pending" || state === "approved";
