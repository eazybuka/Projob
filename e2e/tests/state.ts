// Hands ids from one journey to the next (e.g. the product the seller listed), kept in
// e2e/.journey-state.json (git-ignored).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { dirname, join } from "path";

// Outside test-results/, which Playwright empties at the start of every run.
const FILE = join(__dirname, "..", ".journey-state.json");

export function readState(): Record<string, string> {
  return existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
}
export function saveState(update: Record<string, string>): void {
  mkdirSync(dirname(FILE), { recursive: true });
  writeFileSync(FILE, JSON.stringify({ ...readState(), ...update }, null, 2));
}
export function need(key: string): string {
  const v = readState()[key];
  if (!v) throw new Error(`No ${key} from an earlier journey: run the journeys in order (npx playwright test -c e2e journey)`);
  return v;
}
