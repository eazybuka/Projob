/**
 * Client-side search across everything a user can open in EazyBuka. Firestore
 * has no full-text search, so the app loads a light index and ranks it here:
 * every query word must match (exactly, as a prefix, inside a word, or with a
 * small typo), and title matches outrank matches in secondary text.
 */

export type SearchKind = "product" | "store" | "category" | "event" | "course" | "consultation" | "page";

export interface SearchDoc {
    id: string;
    kind: SearchKind;
    title: string;
    subtitle?: string;
    image?: string;
    href: string;
    /** Secondary text that should match, weighted below the title (brand, tags, city, synonyms…). */
    keywords?: string[];
    /** Small popularity nudge, roughly 0–3. */
    boost?: number;
}

export interface SearchHit extends SearchDoc {
    score: number;
}

export const normalize = (value: string): string =>
    value
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();

export const tokenize = (value: string): string[] => normalize(value).split(" ").filter(Boolean);

/** Edit distance (with transpositions), giving up once it exceeds `max`. */
export function editDistance(a: string, b: string, max: number): number {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const rows: number[][] = [];
    for (let i = 0; i <= a.length; i++) rows.push([i]);
    for (let j = 1; j <= b.length; j++) rows[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
        let rowMin = Infinity;
        for (let j = 1; j <= b.length; j++) {
            const cost = a[i - 1] === b[j - 1] ? 0 : 1;
            let d = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + cost);
            if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
                d = Math.min(d, rows[i - 2][j - 2] + 1);
            }
            rows[i][j] = d;
            rowMin = Math.min(rowMin, d);
        }
        if (rowMin > max) return max + 1;
    }
    return rows[a.length][b.length];
}

const allowedTypos = (word: string) => (word.length >= 7 ? 2 : word.length >= 4 ? 1 : 0);

/** How well one query word matches one indexed word: 0 for no match. */
function wordScore(q: string, word: string): number {
    if (word === q) return 10;
    if (word.startsWith(q)) return 7;
    if (q.length >= 3 && word.includes(q)) return 4;
    const typos = allowedTypos(q);
    if (typos === 0) return 0;
    // Compare against the same-length start of the word too, so "iphne" finds "iphones".
    const head = word.slice(0, q.length);
    if (editDistance(q, word, typos) <= typos || editDistance(q, head, typos) <= typos) return 3;
    return 0;
}

function bestScore(q: string, words: string[]): number {
    let best = 0;
    for (const word of words) {
        const s = wordScore(q, word);
        if (s > best) best = s;
        if (best === 10) break;
    }
    return best;
}

/** Score a document against an already-tokenized query; 0 means it doesn't match. */
export function scoreDoc(queryWords: string[], fullQuery: string, doc: SearchDoc): number {
    if (queryWords.length === 0) return 0;
    const titleWords = tokenize(doc.title);
    const extraWords = tokenize([doc.subtitle ?? "", ...(doc.keywords ?? [])].join(" "));

    let total = 0;
    for (const q of queryWords) {
        const s = Math.max(bestScore(q, titleWords), bestScore(q, extraWords) * 0.5);
        if (s === 0) return 0;
        total += s;
    }

    const title = normalize(doc.title);
    if (title === fullQuery) total += 15;
    else if (title.startsWith(fullQuery)) total += 8;
    else if (title.includes(fullQuery)) total += 3;

    return total + (doc.boost ?? 0);
}

export function search(index: SearchDoc[], query: string, options: { kind?: SearchKind; limit?: number } = {}): SearchHit[] {
    const words = tokenize(query);
    if (words.length === 0) return [];
    const full = words.join(" ");
    const hits: SearchHit[] = [];
    for (const doc of index) {
        if (options.kind && doc.kind !== options.kind) continue;
        const score = scoreDoc(words, full, doc);
        if (score > 0) hits.push({ ...doc, score });
    }
    hits.sort((a, b) => b.score - a.score || a.title.localeCompare(b.title));
    return options.limit ? hits.slice(0, options.limit) : hits;
}

/** Display order of result groups: marketplace first, matching the dashboard. */
export const KIND_ORDER: SearchKind[] = ["product", "store", "category", "event", "course", "consultation", "page"];

export function groupHits(hits: SearchHit[], perGroup: number): { kind: SearchKind; hits: SearchHit[] }[] {
    return KIND_ORDER.map((kind) => ({ kind, hits: hits.filter((h) => h.kind === kind).slice(0, perGroup) })).filter(
        (g) => g.hits.length > 0
    );
}
