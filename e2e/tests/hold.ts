import type { Page, Route } from "@playwright/test";

// UI-04 helper: catch a form's request to the backend in the browser, hold it open, count how
// many were sent, then answer it ourselves. Nothing reaches the server, so a test can press
// "Pay" or "Withdraw" twice on production without anything real happening.

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "*",
  "access-control-allow-methods": "POST, OPTIONS",
};

export interface Held {
  /** The requests caught so far (callable names, or the Auth endpoint's last path part). */
  calls: string[];
  /** Answer every held request with a callable-style error and stop holding. */
  fail(message: string, status?: string): Promise<void>;
  /** Answer every held request with a callable-style result and stop holding. */
  succeed(result: unknown): Promise<void>;
}

/**
 * Hold requests whose name (the last part of the URL path, e.g. `placeProductOrder` or
 * `accounts:signInWithPassword`) is in `names`. Others go through untouched.
 */
export async function hold(page: Page, names: string[]): Promise<Held> {
  const waiting: Route[] = [];
  const calls: string[] = [];
  let answer: ((route: Route) => Promise<void>) | null = null;
  const pattern = /cloudfunctions\.net\/|\.run\.app\/|identitytoolkit\.googleapis\.com\//;
  await page.route(pattern, async (route) => {
    const req = route.request();
    const name = new URL(req.url()).pathname.split("/").pop() || "";
    if (!names.includes(name)) return route.fallback(); // to another hold on this page, else the network
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    calls.push(name);
    if (answer) return answer(route);
    waiting.push(route);
  });
  const respond = async (fn: (route: Route) => Promise<void>) => {
    answer = fn;
    await Promise.all(waiting.splice(0).map(fn));
  };
  return {
    calls,
    fail: (message, status = "FAILED_PRECONDITION") =>
      respond((route) => {
        const auth = route.request().url().includes("identitytoolkit");
        // Firebase Auth answers errors as {error: {message: CODE}}; callables as {error: {status, message}}.
        const body = auth ? { error: { code: 400, message } } : { error: { status, message } };
        return route.fulfill({ status: 400, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify(body) });
      }),
    succeed: (result) =>
      respond((route) =>
        route.fulfill({ status: 200, headers: { ...CORS, "content-type": "application/json" }, body: JSON.stringify({ result }) })
      ),
  };
}
