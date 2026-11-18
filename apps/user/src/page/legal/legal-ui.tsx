import type { ReactNode } from "react";
import { LegalLayout } from "./legal-layout";

// Shared layout for EazyBuka's legal pages (privacy policy, terms): a summary box, contents
// (sticky on computers, folded on phones), numbered sections, and tables that become cards on
// phones.
export type Section = { id: string; title: string; body: ReactNode };

export const P = ({ children }: { children: ReactNode }) => <p className="my-3 leading-7 text-gray-700">{children}</p>;
export const UL = ({ items }: { items: ReactNode[] }) => (
    <ul className="my-3 list-disc space-y-1.5 pl-5 leading-7 text-gray-700">{items.map((it, i) => <li key={i}>{it}</li>)}</ul>
);

// A table on wider screens; on phones each row becomes a small card, so nothing is cut off or
// needs sideways scrolling.
export function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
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


function ContentsList({ sections }: { sections: Section[] }) {
    return (
        <ol className="space-y-1 text-sm">
            {sections.map((s, i) => (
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

export function LegalDocument({ title, effective, glanceTitle, glance, sections }: {
    title: string; effective: string; glanceTitle: string; glance: string[]; sections: Section[];
}) {
    return (
        <LegalLayout title={title} subtitle={`Effective ${effective}`} wide>
            <div className="grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
                <nav aria-label="Contents" className="hidden lg:sticky lg:top-6 lg:block lg:self-start">
                    <p className="mb-3 text-xs font-semibold uppercase tracking-wider text-gray-500">Contents</p>
                    <ContentsList sections={sections} />
                </nav>
                <article className="min-w-0 text-[15px]">
                    <section className="rounded-2xl border border-amber-200 bg-amber-50/70 p-5 sm:p-6">
                        <h2 className="text-base font-bold text-gray-950">{glanceTitle}</h2>
                        <ul className="mt-3 space-y-2 text-sm leading-6 text-gray-800">
                            {glance.map((t) => (
                                <li key={t} className="flex gap-2"><span aria-hidden className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" />{t}</li>
                            ))}
                        </ul>
                    </section>
                    <details className="mt-5 rounded-xl border border-slate-200 lg:hidden">
                        <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold text-gray-900">
                            Contents ({sections.length} sections)
                        </summary>
                        <div className="border-t border-slate-100 px-2 py-2"><ContentsList sections={sections} /></div>
                    </details>
                    {sections.map((s, i) => (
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
