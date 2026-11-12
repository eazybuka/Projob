export interface VerificationStep {
    number: number;
    title: string;
    description: string;
}

/** Field-expert application: identity comes from the one-off KYC, not these steps. */
export const EXPERT_STEPS: VerificationStep[] = [
    { number: 1, title: "Field & Offerings", description: "Choose your field & consultations" },
    { number: 2, title: "Credentials", description: "Certificates, bio & video" },
    { number: 3, title: "Review", description: "Admin review & expert badge" },
];
