import { useNavigate } from "react-router-dom";
import { BadgeCheck, Banknote, Link2, Megaphone, Send, ShieldCheck, Truck, Users } from "lucide-react";
import { useAuth } from "@/context/auth-context";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/components/auth/BrandLogo";
import { BrandLoader } from "@/components/auth/BrandLoader";

// /promote/join (spec 0007 §4.1): the public "Become a promoter" page, the
// link shared on the landing page and social media. It sits outside both
// route guards so it works signed in or out. Signed-out visitors go to
// sign-up or sign-in with state.from set to /promote, so they land on the
// application form afterwards. Copy is static: platform_settings/promoters
// needs a login, so no commission numbers here.

const BACK_TO_PROMOTE = { from: { pathname: "/promote" } };

const steps = [
    { icon: Send, title: "Apply", body: "Sign up and tell us your handle and where you'll share. It takes two minutes." },
    { icon: BadgeCheck, title: "We review", body: "We check every promoter by hand and let you know once you're approved." },
    { icon: Link2, title: "Get your code", body: "Join sellers' campaigns and get your own promo code and share link for each one." },
    { icon: Banknote, title: "Earn", body: "Buyers get a discount with your code, and you earn a commission on every delivered order." },
];

const facts = [
    { icon: Users, text: "Anyone can join. Customers and providers can promote too, but providers never earn on their own products." },
    { icon: Megaphone, text: "Each seller sets the commission and buyer discount for their own campaign, so you pick the offers you like." },
    { icon: Truck, text: "Commission is paid on delivered orders, after a short hold in case of returns." },
    { icon: ShieldCheck, text: "Withdraw your earnings to your Nigerian bank account from your promoter dashboard." },
];

export default function PromoterJoinPage() {
    const { user, loading } = useAuth();
    const navigate = useNavigate();

    const cta = loading ? null : user ? (
        <Button onClick={() => navigate("/promote")} className="bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 font-bold px-6 py-5 rounded-2xl cursor-pointer">
            Go to my promoter page
        </Button>
    ) : (
        <div className="flex flex-col sm:flex-row gap-3">
            <Button onClick={() => navigate("/sign-up", { state: BACK_TO_PROMOTE })} className="bg-[#FFDB58] hover:bg-[#f5cf3f] text-gray-950 font-bold px-6 py-5 rounded-2xl cursor-pointer">
                Apply now
            </Button>
            <Button variant="outline" onClick={() => navigate("/sign-in", { state: BACK_TO_PROMOTE })} className="font-bold px-6 py-5 rounded-2xl cursor-pointer">
                I already have an account
            </Button>
        </div>
    );

    return (
        <div className="min-h-screen w-full bg-[#FAFAFA]">
            <header className="w-full max-w-5xl mx-auto flex items-center justify-between px-4 sm:px-6 py-5">
                <BrandLogo variant="portal" size="md" onClick={() => navigate("/dashboard")} />
            </header>

            <main className="w-full max-w-5xl mx-auto px-4 sm:px-6 pb-16 flex flex-col gap-12">
                <section className="rounded-3xl bg-linear-to-r from-amber-500/20 via-yellow-400/20 to-amber-200/30 border border-amber-300 p-6 sm:p-10 flex flex-col gap-5">
                    <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white/70 px-3 py-1 text-xs font-bold text-amber-800">
                        <Megaphone className="h-3.5 w-3.5" /> EazyBuka Promoters
                    </span>
                    <h1 className="text-3xl sm:text-4xl font-black text-gray-900 tracking-tight max-w-2xl">
                        Earn by sharing products you like
                    </h1>
                    <p className="text-sm sm:text-base text-gray-700 max-w-2xl">
                        Promoters share sellers' products on EazyBuka Marketplace with their own promo code. Your followers save money, and you earn a commission on every order that's delivered.
                    </p>
                    {loading ? <BrandLoader size="sm" message="Just a moment..." /> : cta}
                </section>

                <section className="flex flex-col gap-5">
                    <h2 className="text-xl sm:text-2xl font-black text-gray-900">How it works</h2>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        {steps.map(({ icon: Icon, title, body }, i) => (
                            <div key={title} className="rounded-2xl bg-white border border-gray-100 p-5 shadow-sm flex flex-col gap-2">
                                <div className="flex items-center gap-2">
                                    <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#FFDB58] text-gray-950">
                                        <Icon className="h-4 w-4" />
                                    </span>
                                    <span className="text-xs font-bold text-gray-400">Step {i + 1}</span>
                                </div>
                                <p className="font-bold text-gray-900">{title}</p>
                                <p className="text-sm text-gray-600">{body}</p>
                            </div>
                        ))}
                    </div>
                </section>

                <section className="flex flex-col gap-5">
                    <h2 className="text-xl sm:text-2xl font-black text-gray-900">Good to know</h2>
                    <ul className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {facts.map(({ icon: Icon, text }) => (
                            <li key={text} className="flex items-start gap-3 rounded-2xl bg-white border border-gray-100 p-4 shadow-sm">
                                <Icon className="h-5 w-5 shrink-0 text-amber-600 mt-0.5" />
                                <span className="text-sm text-gray-700">{text}</span>
                            </li>
                        ))}
                    </ul>
                </section>

                <section className="rounded-3xl bg-gray-950 p-6 sm:p-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
                    <div className="space-y-1.5">
                        <h2 className="text-xl sm:text-2xl font-black text-white">Ready to start earning?</h2>
                        <p className="text-sm text-gray-300">Apply today. You'll hear from us once your application is reviewed.</p>
                    </div>
                    {cta}
                </section>
            </main>
        </div>
    );
}
