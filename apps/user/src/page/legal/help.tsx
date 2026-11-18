import { Link } from "react-router-dom";
import { LegalLayout } from "./legal-layout";

// "Help Center" in every EazyBuka email (BUG-066). Contact details are the ones in the privacy policy.
const CONTACT = [
    { label: "Email", value: "eazybuka@gmail.com", href: "mailto:eazybuka@gmail.com" },
    { label: "Phone", value: "+234 916 001 1224", href: "tel:+2349160011224" },
    { label: "Address", value: "No. 29 Chevron Drive, Lekki, Lagos State, Nigeria" },
];

const TOPICS = [
    { q: "Where is my order?", a: "Open My Orders to see each order's status and delivery PIN. Your payment stays in escrow until you confirm delivery.", to: "/order", link: "My Orders" },
    { q: "How do refunds work?", a: "Refunds go back to your EazyBuka wallet or your card, depending on how you paid and why the refund was made. You can see each one in your wallet's history.", to: "/wallet", link: "Wallet" },
    { q: "I can't sign in", a: "Use Forgot password on the sign-in page; we'll email you a link to set a new one.", to: "/forgot-password", link: "Reset my password" },
    { q: "Something else", a: "Email or call us with your order number, and we'll get back to you.", },
];

export default function HelpPage() {
    return (
        <LegalLayout title="Help Center" subtitle="Answers to common questions, and how to reach us">
            <div className="space-y-6">
                {TOPICS.map((t) => (
                    <section key={t.q}>
                        <h2 className="font-bold text-gray-950">{t.q}</h2>
                        <p className="mt-1 text-sm leading-6 text-gray-600">{t.a}</p>
                        {t.to && <Link to={t.to} className="mt-1 inline-block text-sm font-semibold text-amber-700 hover:underline">{t.link} →</Link>}
                    </section>
                ))}
                <section className="rounded-xl bg-amber-50 p-5">
                    <h2 className="font-bold text-gray-950">Contact us</h2>
                    <dl className="mt-3 space-y-2 text-sm">
                        {CONTACT.map((c) => (
                            <div key={c.label} className="flex gap-3">
                                <dt className="w-20 shrink-0 font-semibold text-gray-700">{c.label}</dt>
                                <dd className="text-gray-900">{c.href ? <a href={c.href} className="hover:underline">{c.value}</a> : c.value}</dd>
                            </div>
                        ))}
                    </dl>
                </section>
            </div>
        </LegalLayout>
    );
}
