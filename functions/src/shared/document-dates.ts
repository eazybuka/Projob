// =============================================================================
// DOCUMENT DATE PARSING
//
// Turns the raw OCR text of an identity document into its expiry date.
// Nigerian IDs print dates many ways: "12/05/2030", "12 MAY 2030",
// "12 MAY /MAI 30" (bilingual passports), "2030-05-12", "12MAY30", and the
// passport's machine-readable zone (MRZ) carries it as YYMMDD. So this:
//   1. reads every date it can find, remembering where it sits in the text;
//   2. prefers the MRZ, then a date next to an expiry label;
//   3. otherwise takes the latest date that isn't labelled birth or issue
//      (an expiry is the latest date on an ID).
// Pure functions, unit-tested in test/document-dates.test.ts.
// =============================================================================

const MONTHS: Record<string, number> = {
  JAN: 1, JANUARY: 1, JANV: 1, JANVIER: 1,
  FEB: 2, FEBRUARY: 2, FEV: 2, FEVR: 2, FEVRIER: 2,
  MAR: 3, MARCH: 3, MARS: 3,
  APR: 4, APRIL: 4, AVR: 4, AVRIL: 4,
  MAY: 5, MAI: 5,
  JUN: 6, JUNE: 6, JUIN: 6,
  JUL: 7, JULY: 7, JUIL: 7, JUILLET: 7,
  AUG: 8, AUGUST: 8, AOUT: 8,
  SEP: 9, SEPT: 9, SEPTEMBER: 9, SEPTEMBRE: 9,
  OCT: 10, OCTOBER: 10, OCTOBRE: 10,
  NOV: 11, NOVEMBER: 11, NOVEMBRE: 11,
  DEC: 12, DECEMBER: 12, DECEMBRE: 12,
};

// Longest first so "SEPTEMBER" wins over "SEP".
const MONTH_ALT = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");

const EXPIRY_LABEL = /(EXPIRY|EXPIRES?|EXPIRATION|EXP\b|EXP\.|DATE OF EXP|VALID\s+(UNTIL|TILL|THRU|THROUGH|TO)|DATE D'EXPIRATION)/;
const OTHER_LABEL = /(BIRTH|\bDOB\b|\bD\.O\.B|NAISSANCE|ISSUE|ISSUED|\bDOI\b|DELIVRANCE|DATE OF REG)/;

export interface DateCandidate {
  /** ISO date, YYYY-MM-DD. */
  iso: string;
  /** Character offset in the normalised text. */
  index: number;
  /** Day and month were both ≤ 12 and the order was guessed (day first). */
  ambiguous?: boolean;
}

export interface ExpiryResult {
  /** Best guess at the expiry date (YYYY-MM-DD), or null. */
  expiryDate: string | null;
  /** How it was chosen. */
  source: "mrz" | "label" | "latest" | null;
  /** Every date found, in text order (YYYY-MM-DD). */
  dates: string[];
}

/**
 * Upper-case, strip accents, and fold OCR's common O→0 slips inside digit runs.
 * @param {string} text Raw OCR text.
 * @return {string} Normalised text.
 */
export function normaliseOcrText(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/(?<=\d)O|O(?=\d)/g, "0");
}

/**
 * Expand a two-digit year.
 * @param {number} yy Two-digit year.
 * @param {Date} now Reference date.
 * @return {number} Four-digit year.
 */
function expandYear(yy: number, now: Date): number {
  // Two-digit years: anything up to 30 years ahead is this century, older is the last.
  const pivot = (now.getFullYear() % 100) + 30;
  return yy <= pivot ? 2000 + yy : 1900 + yy;
}

/**
 * YYYY-MM-DD if y/m/d is a real calendar date in a sane range, else null.
 * @param {number} y Year.
 * @param {number} m Month (1-12).
 * @param {number} d Day.
 * @return {string | null} ISO date or null.
 */
export function toIso(y: number, m: number, d: number): string | null {
  if (y < 1900 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Parse a two- or four-digit year.
 * @param {string} raw Digits as printed.
 * @param {Date} now Reference date.
 * @return {number} Four-digit year.
 */
function year(raw: string, now: Date): number {
  const n = parseInt(raw, 10);
  return raw.length <= 2 ? expandYear(n, now) : n;
}

/**
 * Every date in already-normalised text, in order of appearance.
 * @param {string} text Normalised text.
 * @param {Date} now Reference date for two-digit years.
 * @return {DateCandidate[]} Dates found.
 */
export function findDates(text: string, now: Date = new Date()): DateCandidate[] {
  const found: DateCandidate[] = [];
  const taken: Array<[number, number]> = [];
  const overlaps = (s: number, e: number) => taken.some(([a, b]) => s < b && e > a);
  const add = (index: number, length: number, iso: string | null, ambiguous = false) => {
    if (!iso || overlaps(index, index + length)) return;
    taken.push([index, index + length]);
    found.push({iso, index, ...(ambiguous ? {ambiguous} : {})});
  };

  // 12 MAY 2030 · 12-MAY-30 · 12MAY2030 · 12 MAY /MAI 30 (bilingual)
  const dayMonthYear = new RegExp(
    `\\b(\\d{1,2})[\\s./-]*(${MONTH_ALT})(?:\\s*/\\s*(?:${MONTH_ALT}))?[\\s.,/-]*(\\d{4}|\\d{2})(?!\\d)`, "g");
  for (const m of text.matchAll(dayMonthYear)) {
    add(m.index ?? 0, m[0].length, toIso(year(m[3], now), MONTHS[m[2]], parseInt(m[1], 10)));
  }

  // MAY 12, 2030 · MAY 12 2030
  const monthDayYear = new RegExp(`\\b(${MONTH_ALT})[\\s.]+(\\d{1,2})(?:ST|ND|RD|TH)?[\\s,]+(\\d{4})(?!\\d)`, "g");
  for (const m of text.matchAll(monthDayYear)) {
    add(m.index ?? 0, m[0].length, toIso(parseInt(m[3], 10), MONTHS[m[1]], parseInt(m[2], 10)));
  }

  // 2030-05-12 · 2030/05/12 · 2030.05.12
  for (const m of text.matchAll(/\b(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?!\d)/g)) {
    add(m.index ?? 0, m[0].length, toIso(parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)));
  }

  // 12/05/2030 · 12-05-30 · 12.05.2030 · 12 05 2030 (day first, as in Nigeria)
  for (const m of text.matchAll(/\b(\d{1,2})[\s./-]+(\d{1,2})[\s./-]+(\d{4}|\d{2})(?!\d)/g)) {
    const a = parseInt(m[1], 10);
    const b = parseInt(m[2], 10);
    const y = year(m[3], now);
    // Month first only when the second number can't be a month.
    const iso = b > 12 ? toIso(y, a, b) : toIso(y, b, a);
    add(m.index ?? 0, m[0].length, iso, a <= 12 && b <= 12 && a !== b);
  }

  return found.sort((x, y) => x.index - y.index);
}

/**
 * Expiry date from a passport's machine-readable zone (line 2, YYMMDD after the sex marker).
 * @param {string} text Normalised text.
 * @return {string | null} ISO date or null.
 */
export function mrzExpiry(text: string): string | null {
  const compact = text.replace(/[ \t]/g, "");
  // doc no (9) + check, nationality (3), birth YYMMDD + check, sex, expiry YYMMDD + check
  const m = compact.match(/[A-Z0-9<]{9}\d[A-Z<]{3}\d{6}\d[MF<X](\d{6})\d/);
  if (!m) return null;
  const e = m[1];
  // Expiry years are always this century.
  return toIso(2000 + parseInt(e.slice(0, 2), 10), parseInt(e.slice(2, 4), 10), parseInt(e.slice(4, 6), 10));
}

/**
 * The label nearest before a date, looking back over its own line and the one above.
 * @param {string} text Normalised text.
 * @param {number} index Where the date starts.
 * @return {"expiry" | "other" | null} The label kind.
 */
function labelBefore(text: string, index: number): "expiry" | "other" | null {
  const lineStart = text.lastIndexOf("\n", index - 1);
  const prevStart = lineStart > 0 ? text.lastIndexOf("\n", lineStart - 1) : -1;
  const sameLine = text.slice(lineStart + 1, index);
  // The line above counts only as a heading (a label with no figures of its own);
  // otherwise its label belongs to its own date.
  const above = lineStart >= 0 ? text.slice(prevStart + 1, lineStart) : "";
  const prevLine = /\d/.test(above) ? "" : above;
  // Same line wins; only fall back to the line above when this line has no label.
  for (const chunk of [sameLine, prevLine]) {
    const expiry = chunk.search(EXPIRY_LABEL);
    const other = chunk.search(OTHER_LABEL);
    if (expiry === -1 && other === -1) continue;
    // Whichever label sits closest to the date.
    if (expiry > other) return "expiry";
    return "other";
  }
  return null;
}

/**
 * Pick the expiry date out of a document's OCR text.
 * @param {string} rawText OCR text.
 * @param {Date} now Reference date for two-digit years.
 * @return {ExpiryResult} The expiry date, how it was chosen, and all dates.
 */
export function extractExpiryDate(rawText: string, now: Date = new Date()): ExpiryResult {
  const text = normaliseOcrText(rawText || "");
  const candidates = findDates(text, now);
  const dates = [...new Set(candidates.map((c) => c.iso))];

  const mrz = mrzExpiry(text);
  if (mrz) return {expiryDate: mrz, source: "mrz", dates};

  const labelled = candidates.filter((c) => labelBefore(text, c.index) === "expiry");
  if (labelled.length) {
    const latest = labelled.reduce((a, b) => (b.iso > a.iso ? b : a));
    return {expiryDate: latest.iso, source: "label", dates};
  }

  const unlabelled = candidates.filter((c) => labelBefore(text, c.index) !== "other");
  if (unlabelled.length) {
    const latest = unlabelled.reduce((a, b) => (b.iso > a.iso ? b : a));
    return {expiryDate: latest.iso, source: "latest", dates};
  }

  return {expiryDate: null, source: null, dates};
}
