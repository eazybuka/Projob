// Kinds of verification application (verification/{id}.type). One person can
// have several: an identity (KYC) check plus one expert application per field.
const ROLE_META = {
    identity_kyc: {
        label: "Identity (KYC)",
        badge: "bg-emerald-50 text-emerald-700 border border-emerald-200",
    },
    expert: {
        label: "Field Expert",
        badge: "bg-purple-50 text-purple-700 border border-purple-200",
    },
    service: {
        label: "Service Provider",
        badge: "bg-blue-50 text-blue-700 border border-blue-200",
    },
};

/** Normalise a verification type; legacy service applications have none. */
export const applicationType = (type) => (type === "expert" || type === "identity_kyc" ? type : "service");

export const roleMeta = (type) => ROLE_META[applicationType(type)];
