import type { ReactNode } from "react";
import { Link } from "react-router-dom";

/** A plain, readable page for policy and help text: works signed in or out (email links land here). */
export function LegalLayout({ title, subtitle, children, wide = false }: { title: string; subtitle?: string; children: ReactNode; wide?: boolean }) {
    return (
        <div className="min-h-screen bg-slate-50">
            <header className="border-b border-slate-200 bg-white">
                <div className={`mx-auto flex ${wide ? "max-w-6xl" : "max-w-3xl"} items-center justify-between px-4 py-4`}>
                    <Link to="/" className="text-lg font-black text-gray-950">EazyBuka</Link>
                    <nav className="flex gap-4 text-sm font-semibold text-gray-600">
                        <Link to="/help" className="hover:text-gray-950">Help</Link>
                        <Link to="/terms" className="hover:text-gray-950">Terms</Link>
                        <Link to="/privacy" className="hover:text-gray-950">Privacy</Link>
                    </nav>
                </div>
            </header>
            <main className={`mx-auto ${wide ? "max-w-6xl" : "max-w-3xl"} px-4 py-10`}>
                <h1 className="text-3xl font-black tracking-tight text-gray-950">{title}</h1>
                {subtitle && <p className="mt-2 text-sm text-gray-500">{subtitle}</p>}
                <div className="mt-8 rounded-2xl border border-slate-200 bg-white p-5 sm:p-8">{children}</div>
            </main>
        </div>
    );
}
