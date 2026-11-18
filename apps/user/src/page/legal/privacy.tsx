import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LegalLayout } from "./legal-layout";

// The EazyBuka privacy policy, written from what the apps and backend actually do (BUG-066).
// Keep it true: when a feature starts collecting something new, or a new processor is added,
// update the matching section and EFFECTIVE.
export const POLICY_EFFECTIVE = "18 November 2026";

const COMPANY = "EazyBuka Technologies Inc.";
const CONTACT = { email: "eazybuka@gmail.com", phone: "+234 916 001 1224", address: "No. 29 Chevron Drive, Lekki, Lagos State, Nigeria" };

type Section = { id: string; title: string; body: ReactNode };

const P = ({ children }: { children: ReactNode }) => <p className="my-3 leading-7 text-gray-700">{children}</p>;
const UL = ({ items }: { items: ReactNode[] }) => (
    <ul className="my-3 list-disc space-y-1.5 pl-5 leading-7 text-gray-700">{items.map((it, i) => <li key={i}>{it}</li>)}</ul>
);
// A table on wider screens; on phones each row becomes a small card, so nothing is cut off or
// needs sideways scrolling.
function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
    return (
        <>
            <div className="my-4 hidden overflow-hidden rounded-xl border border-slate-200 sm:block">
                <table className="w-full text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-gray-500">
                        <tr>{head.map((h) => <th key={h} className="px-4 py-3 font-semibold">{h}</th>)}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {rows.map((r, i) => (
                            <tr key={i} className="align-top">{r.map((c, j) => <td key={j} className={`px-4 py-3 leading-6 ${j === 0 ? "w-48 font-medium text-gray-900" : "text-gray-700"}`}>{c}</td>)}</tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <div className="my-4 space-y-3 sm:hidden">
                {rows.map((r, i) => (
                    <div key={i} className="rounded-xl border border-slate-200 p-4">
                        <p className="font-semibold text-gray-950">{r[0]}</p>
                        {r.slice(1).map((c, j) => (
                            <div key={j} className="mt-2">
                                <p className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">{head[j + 1]}</p>
                                <p className="mt-0.5 text-sm leading-6 text-gray-700">{c}</p>
                            </div>
                        ))}
                    </div>
                ))}
            </div>
        </>
    );
}

const SECTIONS: Section[] = [
    {
        id: "who-we-are",
        title: "Who we are",
        body: (
            <>
                <P>
                    {COMPANY} ("EazyBuka", "we", "us") runs the EazyBuka marketplace: the customer app, where people shop for products, buy event
                    tickets, take courses and book consultations with field experts, and the provider app, where sellers, event organisers, course
                    creators and experts run their business. We are the data controller for the personal data described here.
                </P>
                <P>
                    This policy explains what we collect, why, who we share it with, how long we keep it and the rights you have under the Nigeria
                    Data Protection Act 2023 (NDPA). It applies to both apps and to the emails we send.
                </P>
            </>
        ),
    },
    {
        id: "what-we-collect",
        title: "What we collect",
        body: (
            <>
                <P>We collect only what we need to run the service. What we hold depends on how you use EazyBuka.</P>
                <Table
                    head={["Information", "What it includes", "When we collect it"]}
                    rows={[
                        ["Account details", "Your name, email address, password (stored by Google's sign-in service, never visible to us), and, if you add them, phone number, address, profile and cover photos, store name and bio", "When you sign up (with an email code or Google) and when you edit your profile"],
                        ["Orders and bookings", "What you buy or book, delivery address and phone, delivery PIN, tickets, course enrolments and exam answers, consultation date, time and place, reviews and ratings you leave", "When you check out, book or take part"],
                        ["Payments and wallet", "Payment references, amounts and status, your EazyBuka wallet balance and history, and the bank account (bank, account number, account name) you choose for payouts. Card details go straight to Paystack: we never see or store your card number", "When you pay, top up, withdraw or receive a refund"],
                        ["Identity verification (providers and experts)", "Your ID type and number (NIN, driver's licence, voter's card or international passport), photos of the ID, a proof of address (utility bill or bank statement), certificates and a short introduction video for experts", "When you apply to be verified"],
                        ["Location", "Your device's location while you use location features, and the city and state you show on a public profile", "Only when you allow it: to find experts near you, for in-person consultation tracking, and to match nearby providers"],
                        ["Messages and calls", "Messages you send in EazyBuka chats, and the photos you attach when you approve an order or report a problem. Video consultations are live calls; we don't record them", "When you use chat, calls, approvals or disputes"],
                        ["Promoter activity", "Your promoter handle, the campaigns you join, commissions, and how many times your share links are opened", "If you become a promoter"],
                        ["Device and security", "A device identifier calculated on your device (used only to limit repeated sign-up codes and password resets), the notification token for your device, and error reports when the app crashes (linked to your account ID only)", "While you use the apps"],
                    ]}
                />
                <P>We don't use advertising cookies, advertising trackers or third-party analytics, and we don't buy personal data about you from anyone.</P>
            </>
        ),
    },
    {
        id: "how-we-use",
        title: "How we use it, and why we're allowed to",
        body: (
            <>
                <P>The NDPA requires a lawful basis for each use of personal data. Ours are:</P>
                <Table
                    head={["What we do", "Lawful basis"]}
                    rows={[
                        ["Run your account, take payments, hold money in escrow, deliver orders, tickets, courses and consultations, and pay sellers, experts and promoters", "Performing our contract with you"],
                        ["Verify providers' identity, match bank account names before payouts, keep financial and tax records, and respond to lawful requests", "Legal obligation, and our legitimate interest in keeping the marketplace safe"],
                        ["Prevent fraud and abuse: rate limits, device identifiers, the two-person check on money adjustments, dispute review", "Legitimate interest"],
                        ["Send transactional emails and notifications (codes, receipts, order updates, payouts)", "Performing our contract with you"],
                        ["Use your device's location", "Your consent, which you can withdraw in your device settings at any time"],
                        ["Fix bugs from error reports", "Legitimate interest"],
                    ]}
                />
                <P>We don't sell your personal data, and we don't use it for automated decisions that have legal or similarly significant effects on you.</P>
            </>
        ),
    },
    {
        id: "what-others-see",
        title: "What other people on EazyBuka can see",
        body: (
            <UL
                items={[
                    "Sellers and experts can see the name, delivery or meeting details and messages they need to complete your order or booking.",
                    "Customers can see a provider's public profile: display name, photo, cover photo, bio, city and state, verified badge, ratings, reviews and listings. Contact details are hidden from public profiles.",
                    "Reviews you leave are shown with your name.",
                    "Messages you send are seen by the people you send them to.",
                ]}
            />
        ),
    },
    {
        id: "who-we-share-with",
        title: "Who we share it with",
        body: (
            <>
                <P>We use these service providers to run EazyBuka. They process data on our instructions and may not use it for their own purposes.</P>
                <Table
                    head={["Provider", "What they do for us"]}
                    rows={[
                        ["Google (Firebase and Google Cloud)", "Sign-in, our database and file storage, servers, push notifications, reading dates on ID documents (Cloud Vision), and sending our emails"],
                        ["Paystack", "Card and bank payments, refunds, payouts to bank accounts, and confirming a bank account's name"],
                        ["Stream", "Live video for consultations"],
                        ["Termii", "Text messages with phone verification codes for providers"],
                        ["Sentry", "Crash and error reports"],
                        ["Vercel", "Hosting the EazyBuka web apps"],
                        ["MapTiler and OpenStreetMap", "Map images; they see the area of the map you're viewing and your IP address"],
                    ]}
                />
                <P>
                    We may also share information when the law requires it, to protect users or the public from harm or fraud, or with a buyer if
                    EazyBuka's business is sold, in which case this policy continues to apply.
                </P>
            </>
        ),
    },
    {
        id: "international-transfers",
        title: "Where your data is stored",
        body: (
            <P>
                Our database, files and servers are hosted by Google Cloud in the United States, and some of our other providers also process data
                outside Nigeria. Where we transfer personal data out of Nigeria, we rely on the safeguards the NDPA allows, such as the providers'
                data protection terms, and we only use providers that protect data to a standard comparable to Nigerian law.
            </P>
        ),
    },
    {
        id: "how-long",
        title: "How long we keep it",
        body: (
            <UL
                items={[
                    "Your account information: while your account is open.",
                    "When you delete your account: we erase your name, contact details, address, photos, ID documents and saved bank accounts, take your listings down and clear your details from past orders (see “Deleting your account”).",
                    "Payment, order, wallet and payout records: as long as financial and tax laws require, kept without your personal details once your account is deleted.",
                    "Copies of the emails we send: 30 days.",
                    "Error reports: up to 90 days.",
                ]}
            />
        ),
    },
    {
        id: "your-rights",
        title: "Your rights",
        body: (
            <>
                <P>Under the NDPA you have the right to:</P>
                <UL
                    items={[
                        <><strong>Access</strong> the personal data we hold about you and get a copy of it.</>,
                        <><strong>Correct</strong> it. Most details can be changed in Settings; a provider's verified name and a payout name are changed through support, because payouts depend on them.</>,
                        <><strong>Delete</strong> your account and personal data (see below).</>,
                        <><strong>Object to or restrict</strong> how we use it, and <strong>withdraw consent</strong> you've given, such as location access.</>,
                        <><strong>Receive your data</strong> in a portable format.</>,
                        <><strong>Complain</strong> to the Nigeria Data Protection Commission (ndpc.gov.ng).</>,
                    ]}
                />
                <P>To use any of these rights, contact us using the details below. We'll answer within 30 days and won't charge you.</P>
            </>
        ),
    },
    {
        id: "deleting-your-account",
        title: "Deleting your account",
        body: (
            <>
                <P>
                    You can ask us to delete your account in <strong>Settings → Account &amp; Security → Delete Account</strong>. We'll email you to
                    confirm we've received your request and complete it within 30 days. Before deleting, we settle anything outstanding, such as money
                    in your wallet or an order that's still in progress, and contact you if we need anything.
                </P>
                <P>
                    When your account is deleted, we erase your personal details and email you to confirm. We keep the payment and order records the
                    law requires, without your personal details. If we can't delete your account yet, we'll tell you why.
                </P>
            </>
        ),
    },
    {
        id: "security",
        title: "How we protect it",
        body: (
            <UL
                items={[
                    "Data travels over encrypted connections (HTTPS).",
                    "Security rules control who can read each piece of data; ID documents can only be seen by you and EazyBuka's verification team.",
                    "Payments are held in escrow, and every money movement is recorded in a double-entry ledger; changes to it need two administrators.",
                    "We'll never ask for your password, PIN or card details by email or phone.",
                ]}
            />
        ),
    },
    {
        id: "on-your-device",
        title: "Storage on your device",
        body: (
            <P>
                The apps keep some information on your device so they load quickly and work with a weak connection: a copy of data you've viewed,
                your cart if you're not signed in, and your preferences. It stays on your device until you clear the app's or browser's data for
                EazyBuka. We don't use cookies for advertising.
            </P>
        ),
    },
    {
        id: "children",
        title: "Children",
        body: (
            <P>
                EazyBuka is for people aged 18 and over. We don't knowingly collect data from children. If you believe a child has given us
                personal data, contact us and we'll delete it.
            </P>
        ),
    },
    {
        id: "changes",
        title: "Changes to this policy",
        body: (
            <P>
                When we change this policy we'll update the date at the top. If a change affects you significantly, we'll tell you by email or in
                the app before it takes effect.
            </P>
        ),
    },
    {
        id: "contact",
        title: "Contact us",
        body: (
            <>
                <P>For privacy questions or to use your rights, contact EazyBuka's data protection team:</P>
                <dl className="my-4 grid gap-3 rounded-xl bg-slate-50 p-5 text-sm sm:grid-cols-[120px_1fr]">
                    <dt className="font-semibold text-gray-900">Company</dt><dd className="text-gray-700">{COMPANY}</dd>
                    <dt className="font-semibold text-gray-900">Email</dt><dd className="text-gray-700"><a className="underline" href={`mailto:${CONTACT.email}`}>{CONTACT.email}</a></dd>
                    <dt className="font-semibold text-gray-900">Phone</dt><dd className="text-gray-700">{CONTACT.phone}</dd>
                    <dt className="font-semibold text-gray-900">Address</dt><dd className="text-gray-700">{CONTACT.address}</dd>
                </dl>
                <P>You can also see common answers in our <Link className="font-semibold text-amber-700 underline" to="/help">Help Center</Link>.</P>
            </>
        ),
    },
];

function ContentsList() {
    return (
        <ol className="space-y-1 text-sm">
            {SECTIONS.map((s, i) => (
                <li key={s.id}>
                    <a href={`#${s.id}`} className="flex gap-2 rounded-md px-2 py-1.5 text-gray-600 hover:bg-slate-100 hover:text-gray-900">
                        <span className="w-6 shrink-0 text-gray-400 tabular-nums">{i + 1}.</span>
                        <span>{s.title}</span>
                    </a>
                </li>
            ))}
        </ol>
    );
}

const AT_A_GLANCE = [
    "We collect what we need to run your orders, bookings, payments and account, and nothing for advertising.",
    "We never see your card number: Paystack handles card payments.",
    "We don't sell your data.",
    "You can see, correct or delete your data, and delete your account from Settings.",
];

// Linked from every EazyBuka email (BUG-066).
export default function PrivacyPage() {
    return (
        <LegalLayout title="Privacy Policy" subtitle={`Effective ${POLICY_EFFECTIVE}`} wide>
            <div className="grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
                {/* Computers: contents in a sticky column. Phones: folded under the summary (below). */}
                <nav aria-label="Contents" className="hidden lg:sticky lg:top-6 lg:block lg:self-start">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">Contents</p>
                    <ContentsList />
                </nav>
                <article className="min-w-0 text-[15px]">
                    <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 sm:p-6">
                        <h2 className="text-base font-bold text-gray-950">Privacy at a glance</h2>
                        <ul className="mt-3 space-y-2 text-sm leading-6 text-gray-800">
                            {AT_A_GLANCE.map((t) => (
                                <li key={t} className="flex gap-2"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{t}</li>
                            ))}
                        </ul>
                    </section>
                    <details className="mt-5 rounded-xl border border-slate-200 lg:hidden">
                        <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-gray-900">
                            Contents ({SECTIONS.length} sections)
                        </summary>
                        <div className="border-t border-slate-100 px-2 py-2"><ContentsList /></div>
                    </details>
                    {SECTIONS.map((s, i) => (
                        <section key={s.id} id={s.id} className="scroll-mt-6 border-b border-slate-100 py-8 last:border-0">
                            <h2 className="text-xl font-bold tracking-tight text-gray-950">
                                <span className="mr-2 text-gray-400 tabular-nums">{i + 1}.</span>{s.title}
                            </h2>
                            {s.body}
                        </section>
                    ))}
                </article>
            </div>
        </LegalLayout>
    );
}
