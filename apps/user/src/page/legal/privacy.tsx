import { LegalLayout } from "./legal-layout";
import { POLICY_EFFECTIVE, POLICY_HTML } from "./policy-content";

// Linked from every EazyBuka email (BUG-066). The text is our own static policy, not user input.
export default function PrivacyPage() {
    return (
        <LegalLayout title="Privacy Policy" subtitle={`Effective ${POLICY_EFFECTIVE}`}>
            <article
                className="text-sm leading-7 text-gray-700 [&_h2]:mt-8 [&_h2]:mb-3 [&_h2]:text-lg [&_h2]:font-bold [&_h2]:text-gray-950 [&_h3]:mt-5 [&_h3]:mb-2 [&_h3]:font-semibold [&_h3]:text-gray-900 [&_p]:my-3 [&_ul]:my-3 [&_ul]:list-disc [&_ul]:pl-6 [&_li]:my-1 [&_strong]:text-gray-900 [&_.note]:rounded-xl [&_.note]:bg-amber-50 [&_.note]:p-4"
                dangerouslySetInnerHTML={{ __html: POLICY_HTML }}
            />
        </LegalLayout>
    );
}
