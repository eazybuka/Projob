import { Link } from "react-router-dom";
import { LegalDocument, P, Table, UL, type Section } from "./legal-ui";

// EazyBuka's terms of service, written from the rules the apps and backend enforce (fees in
// shared/pricing.ts, escrow and holds in payments/, consultation cancellations in
// shared/cancellation.ts, withdrawals in payments/payouts.ts). When a rule or fee changes in the
// code, change it here too and update EFFECTIVE.
export const TERMS_EFFECTIVE = "18 November 2026";
const COMPANY = "EazyBuka Technologies Inc.";

const SECTIONS: Section[] = [
    {
        id: "about",
        title: "About these terms",
        body: (
            <>
                <P>
                    These terms are an agreement between you and {COMPANY} ("EazyBuka", "we", "us"). They apply when you use the EazyBuka customer app or
                    provider app to buy, sell, book, teach, host events or promote. By creating an account or using EazyBuka, you agree to them and to
                    our <Link className="font-semibold text-amber-700 underline" to="/privacy">Privacy Policy</Link>.
                </P>
                <P>You must be 18 or over to use EazyBuka. If you use it for a business, you confirm you're allowed to accept these terms for that business.</P>
            </>
        ),
    },
    {
        id: "how-it-works",
        title: "How EazyBuka works",
        body: (
            <>
                <P>
                    EazyBuka is a marketplace. Sellers sell products, organisers sell event tickets, creators sell courses, and field experts sell
                    consultations; we provide the platform, take payment and hold it safely until the order is done. Unless we say otherwise, the
                    seller, organiser, creator or expert (the "provider") is responsible for what they offer, and the contract for it is between you
                    and them.
                </P>
                <P>
                    To protect both sides, most payments are held in <strong>escrow</strong>: we keep the money and only pay the provider when the
                    order is complete, as described below.
                </P>
            </>
        ),
    },
    {
        id: "account",
        title: "Your account",
        body: (
            <UL
                items={[
                    "Give accurate details and keep them up to date. Use your own account only, and keep your password and sign-in codes private.",
                    "You're responsible for what happens in your account. Tell us straight away if you think someone else has used it.",
                    "Providers must verify their identity (an ID document and proof of address) before they can withdraw earnings. Experts are reviewed before they're listed.",
                    "We may refuse, suspend or close an account that breaks these terms or puts other users at risk (see “Suspending and closing accounts”).",
                ]}
            />
        ),
    },
    {
        id: "buying",
        title: "Buying, paying and fees",
        body: (
            <>
                <P>
                    Prices are in naira. Before you pay, the app shows the full amount, including any fees and VAT. You can pay by card or bank through
                    Paystack, or from your EazyBuka wallet. We don't see or store your card number.
                </P>
                <Table
                    head={["What you buy", "What you pay", "Where the money goes"]}
                    rows={[
                        ["Marketplace products", "The item price plus delivery (pickup is free)", "Held in escrow until you confirm you've received the items or give the seller your delivery PIN"],
                        ["Event tickets", "The ticket price, a 5% service fee and 7.5% VAT on the price and fee", "Held until the event has taken place, then paid to the organiser after a 48-hour hold"],
                        ["Courses", "The course price", "Your access starts at once; the creator's share is paid after a 48-hour hold"],
                        ["Consultations", "The expert's fee, 7.5% VAT, a 2.5% service fee and, for in-person sessions, a transport fee shown in your quote", "Held in escrow until the session is done and approved"],
                    ]}
                />
                <P>
                    <strong>Your delivery PIN releases the seller's money.</strong> Only give it to the seller or rider once you have the items and
                    they're as described. If there's a problem, report it in the order before you confirm or share your PIN.
                </P>
            </>
        ),
    },
    {
        id: "cancellations-refunds",
        title: "Cancellations and refunds",
        body: (
            <>
                <P>
                    <strong>Marketplace orders.</strong> If an item doesn't arrive or isn't as described, report a problem in the order before you
                    confirm delivery. We review the order and the photos and messages on both sides, and may refund you from escrow. We don't release a
                    seller's money while a problem you reported is open.
                </P>
                <P>
                    <strong>Events.</strong> If an organiser cancels an event, everyone who paid gets a full refund to the card or account they paid
                    with.
                </P>
                <P><strong>Consultations.</strong></P>
                <Table
                    head={["What happens", "Your refund"]}
                    rows={[
                        ["You cancel 24 hours or more before the session", "Everything you paid"],
                        ["You cancel within 30 minutes of paying, and the session is at least 3 hours away", "Everything you paid"],
                        ["You cancel later than that", "75% of the session price, plus the transport fee in full"],
                        ["You cancel after an in-person expert has set off", "Everything except a travel allowance for the expert (₦2,000 or 20% of the total, whichever is less)"],
                        ["The expert cancels or doesn't show up", "Everything you paid"],
                        ["The expert starts 15 or more minutes late", "25% of the session price (not the transport fee)"],
                    ]}
                />
                <P>
                    After a consultation, approve it or report a problem in the app. If you do neither, it's approved automatically 24 hours after it
                    ends and the expert is paid. Refunds go to your EazyBuka wallet or, where offered, back to your card.
                </P>
            </>
        ),
    },
    {
        id: "wallet",
        title: "Your EazyBuka wallet",
        body: (
            <UL
                items={[
                    "You can top up your wallet by card or bank and spend it on EazyBuka. Refunds may also be paid into it.",
                    "The wallet isn't a bank account and doesn't earn interest. Money you top up is for spending on EazyBuka; only earnings (providers) and commissions (promoters) can be withdrawn to a bank.",
                    "Every movement of money is recorded. If we find a mistake, such as money credited twice, we may correct your balance and will tell you.",
                ]}
            />
        ),
    },
    {
        id: "providers",
        title: "Selling and providing on EazyBuka",
        body: (
            <>
                <UL
                    items={[
                        "Your listings, events, courses and consultation offers must be accurate, legal and yours to sell, with honest prices, photos and descriptions.",
                        "Fulfil what you sell: dispatch orders promptly, run events as advertised, deliver courses as described, and turn up to consultations on time.",
                        "Keep payments on EazyBuka. Don't ask buyers to pay you outside the app or share contact details to get around escrow.",
                    ]}
                />
                <Table
                    head={["You sell", "EazyBuka's fee", "When you're paid"]}
                    rows={[
                        ["Marketplace products", "5% of the price of the goods (not delivery)", "When the buyer confirms receipt or gives you the delivery PIN, after a 48-hour hold"],
                        ["Courses", "15% of the course price", "After a 48-hour hold from the sale"],
                        ["Consultations", "15% of your fee", "When the client approves the session (or 24 hours after it ends), after a 48-hour hold"],
                        ["Event tickets", "None from you: buyers pay the service fee", "After the event has taken place, after a 48-hour hold"],
                    ]}
                />
                <P>
                    If an order is refunded after you've been paid, we take the matching amount back from your earnings or wallet. Earnings on hold are
                    shown in your wallet until they're released.
                </P>
            </>
        ),
    },
    {
        id: "withdrawals",
        title: "Withdrawals",
        body: (
            <UL
                items={[
                    "The minimum withdrawal is ₦1,000. We may set daily limits and review any withdrawal before it's paid; your first withdrawal is always reviewed.",
                    "Withdrawals only go to bank accounts in your payout name. For a verified provider, that's the name on your ID; for anyone else, it's the name your bank confirms on your first withdrawal. Only support can change it.",
                    "We send withdrawals through Paystack. If a transfer fails or is reversed by your bank, the money comes back to your wallet.",
                ]}
            />
        ),
    },
    {
        id: "promoters",
        title: "Promoters",
        body: (
            <UL
                items={[
                    "Promoters share codes and links for sellers' campaigns and earn the commission each campaign offers on paid orders.",
                    "A commission is held until the order is delivered, then for a further 48 hours, before you can withdraw it. If the order is refunded, the commission is cancelled or taken back.",
                    "You can't use your own code, promote your own products, or use spam, misleading claims or fake orders. We may remove you from a campaign or the programme for misuse, and cancel commissions earned that way.",
                ]}
            />
        ),
    },
    {
        id: "content",
        title: "Reviews and your content",
        body: (
            <>
                <P>
                    You keep ownership of what you upload: photos, listings, course material, reviews and messages. You give EazyBuka permission to
                    store, display and adapt it (for example, resizing photos) to run and promote the marketplace while it's on EazyBuka.
                </P>
                <P>
                    Reviews must be honest and about a real order. We may remove content that breaks these terms or the law. EazyBuka's name, logo and
                    app design belong to us.
                </P>
            </>
        ),
    },
    {
        id: "not-allowed",
        title: "Things you mustn't do",
        body: (
            <UL
                items={[
                    "Sell or offer anything illegal, stolen, counterfeit, dangerous or that you have no right to sell.",
                    "Commit fraud: fake orders, fake reviews, stolen cards, or misusing refunds, codes or promotions.",
                    "Harass, threaten or discriminate against anyone, or share someone's personal information without permission.",
                    "Take payments or arrange deals outside EazyBuka for orders started on it.",
                    "Interfere with the apps: probe for weaknesses, overload them, scrape them, or access accounts or data that aren't yours.",
                ]}
            />
        ),
    },
    {
        id: "disputes",
        title: "Problems between users",
        body: (
            <P>
                If something goes wrong with an order, report it in the app. We review the order details, photos, messages and any evidence both
                sides send, and decide whether escrow is released, refunded or split. We aim to be fair to both sides, but our decision doesn't take
                away any rights you have under Nigerian law, including the Federal Competition and Consumer Protection Act.
            </P>
        ),
    },
    {
        id: "suspension",
        title: "Suspending and closing accounts",
        body: (
            <>
                <P>
                    We may limit, suspend or close an account, remove listings or hold payments while we investigate, if we reasonably believe it
                    breaks these terms, the law, or puts other users or EazyBuka at risk. Where we can, we'll tell you why.
                </P>
                <P>
                    You can close your account at any time from Settings. We settle anything outstanding first, as described in the Privacy Policy.
                </P>
            </>
        ),
    },
    {
        id: "liability",
        title: "Our responsibility",
        body: (
            <UL
                items={[
                    "We work to keep EazyBuka available and secure, but we can't promise it will always be uninterrupted or error-free.",
                    "Providers are responsible for the goods, events, courses and advice they offer. Our responsibility is to run the platform and handle payments and escrow as these terms describe.",
                    "As far as the law allows, we're not responsible for indirect losses, such as lost profits or business, and our total responsibility to you for any claim is limited to the fees you paid EazyBuka in the 12 months before it.",
                    "Nothing in these terms limits responsibility that can't be limited under Nigerian law.",
                ]}
            />
        ),
    },
    {
        id: "changes",
        title: "Changes to these terms",
        body: (
            <P>
                We may update these terms as EazyBuka changes. We'll update the date at the top and, for important changes, tell you by email or in the
                app before they take effect. If you keep using EazyBuka after that, the new terms apply.
            </P>
        ),
    },
    {
        id: "law",
        title: "Governing law",
        body: (
            <P>
                These terms are governed by the laws of the Federal Republic of Nigeria. Any dispute that we can't resolve together will be decided by
                the courts of Lagos State, Nigeria.
            </P>
        ),
    },
    {
        id: "contact",
        title: "Contact us",
        body: (
            <>
                <P>Questions about these terms? Contact us:</P>
                <dl className="my-4 grid gap-3 rounded-xl bg-slate-50 p-5 text-sm sm:grid-cols-[120px_1fr]">
                    <dt className="font-semibold text-gray-900">Company</dt><dd className="text-gray-700">{COMPANY}</dd>
                    <dt className="font-semibold text-gray-900">Email</dt><dd className="text-gray-700"><a className="underline" href="mailto:eazybuka@gmail.com">eazybuka@gmail.com</a></dd>
                    <dt className="font-semibold text-gray-900">Phone</dt><dd className="text-gray-700">+234 916 001 1224</dd>
                    <dt className="font-semibold text-gray-900">Address</dt><dd className="text-gray-700">No. 29 Chevron Drive, Lekki, Lagos State, Nigeria</dd>
                </dl>
            </>
        ),
    },
];

const AT_A_GLANCE = [
    "EazyBuka holds your payment in escrow; the provider is only paid when your order is done.",
    "Only give your delivery PIN once you have your items. It releases the seller's money.",
    "You see every fee before you pay, and refunds follow the rules below.",
    "Providers verify their identity before withdrawing, and payouts only go to bank accounts in your payout name.",
];

export default function TermsPage() {
    return <LegalDocument title="Terms of Service" effective={TERMS_EFFECTIVE} glanceTitle="The essentials" glance={AT_A_GLANCE} sections={SECTIONS} />;
}
