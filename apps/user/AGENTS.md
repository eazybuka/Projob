# EazyBuka — User App

You are a principal-level engineer building EazyBuka, aServices marketplace, user-facing web app. Users request on-demand **services** (matched to a
nearby verified provider) and book paid **consultations** with **field experts**. Providers and
experts live in separate apps; this repo only creates requests and listens for outcomes.

Your job: understand the request, use the right skills, write a clear
implementation

prompt, get approval, then implement.


## 1. Workflow

1. Read AGENTS.md.

2. Read the skills named in the prompt + any clearly needed supporting
   skills.

3. Inspect relevant code.

4. Ask a focused question only if there's real ambiguity.

5. Write a detailed prompt file in prompts/.

6. Ask: "I prepared the implementation prompt at prompts/<name>.md.
   Good to execute?"

7. Implement only after approval.

8. Run available checks.

9. Share exact test steps.


Services marketplace, user-facing web app. Users request on-demand **services** (matched to a
nearby verified provider) and book paid **consultations** with **field experts**. Providers and
experts live in separate apps; this repo only creates requests and listens for outcomes.

## Stack

- **Language / Runtime**: TypeScript ~5.9 (`strict`), Node for tooling
- **Framework**: React 19 SPA on Vite 7 (not Next.js, no SSR, no server components)
- **Key dependencies**: Firebase 12 (Auth, Firestore, Storage, Functions, FCM), React Router DOM 7, shadcn/ui + Radix + Tailwind CSS 4, react-hook-form + zod, Paystack (in Functions)
- **Package manager**: npm (separate install in `functions/`)

## Build approach

<TBD, set by /scope>

## Commands

```bash
# Install
npm install            # then: cd functions && npm install

# Dev server
npm run dev            # Vite (localhost:5173); service worker + FCM run in dev too

# Build
npm run build          # tsc -b && vite build
cd functions && npm run build   # must pass before deploying functions

# Lint
npm run lint

# Test
# none configured yet
```

## Specs

Stored in `docs/specs/`. Format: `docs/specs/NNNN-title.md`. (None yet.)

## Rules

- **Firebase is initialised once** in `src/config/firebase.ts`; always import `auth`, `db`, `storage`, `functions`, `messaging` from there.
- **No secrets or privileged writes on the client.** Money, order creation, matching, and cross-user writes are Cloud Functions only. `orders`, `payments`, `wallets` are backend-write; client reads only.
- **Realtime UX uses `onSnapshot`** on the request/order doc, and always unsubscribes on cleanup. Never poll in a loop.
- **Field names are camelCase** and match the status machines (`paymentStatus`, `unpaid`/`paid`). Payment verification stays idempotent.
- **Prices are system-defined** (catalog price + fixed VAT + transport formula); a provider never sets the price on the user side.
- **Filenames are kebab-case.** Pages/route screens/guards `export default`; hooks, `lib/`, `services/`, `components/ui/*` use named exports.
- **Guests can browse.** `/` redirects to `/dashboard`; dashboard, marketplace (home, search, product), provider profiles (`/providers/:id`; the old `/marketplace/store/:id` redirects there), events, courses and field-expert list/detail pages are public, everything else sits behind `ProtectedRoute` (sign-in lives at `/sign-in`). Any action that needs an account goes through `useRequireAuth()` (`if (!requireAuth("buy tickets")) return;`), which opens the sign-in prompt. Queries on public pages must filter on the field the guest read rule checks (e.g. events `status`, experts `verified`). See `prompts/guest-browsing.md`. Guests keep a cart on the device (`src/lib/guest-cart.ts`, localStorage `eb.guestCart`); `CartProvider` merges it into the account cart at sign-in and clears it on sign-out.
- **Path alias `@/` → `src/`.** Use it; don't climb more than one relative level.
- **Errors:** wrap Firestore/network/callable calls in try/catch, surface a human message via `toast` (sonner), log the raw detail to `console`. Brand accent is `#FFDB58` (mustard).
- Full conventions in `context/code-standards.md`; full system design, data model, and status machines in `context/architecture.md`. Read these before non-trivial work.

## Context files

- [functions/AGENTS.md](functions/AGENTS.md): Firebase Cloud Functions — matching, payments, notifications, schedulers.
- Deep project docs (hand-curated) live in `context/`: `architecture.md`, `code-standards.md`, plus UI/build notes.

## Agent skills

- [firebase-basics](.agents/skills/firebase-basics/): `firebase/agent-skills`, Firebase CLI setup, project selection, config files.
- [firebase-auth-basics](.agents/skills/firebase-auth-basics/): `firebase/agent-skills`, Firebase Authentication setup and secure data-access patterns.
- [firebase-security-rules-auditor](.agents/skills/firebase-security-rules-auditor/): `firebase/agent-skills`, audit `firestore.rules`/`storage.rules` for security.
- [shadcn](.agents/skills/shadcn/): `shadcn/ui`, add/compose/fix shadcn/ui components (reads `components.json`).
- [vercel-react-best-practices](.agents/skills/vercel-react-best-practices/): `vercel-labs/agent-skills`, React 19 performance and patterns.
- [tailwind-4-docs](.agents/skills/tailwind-4-docs/): `lombiq/tailwind-agent-skills`, Tailwind CSS 4 reference (v4 changed a lot).

Declined: paystack (rexedge/paystack)
MCP servers: firebase (connected), context7 (connected), Paystack (recommended — PaystackOSS/paystack-mcp-server, connect in your MCP settings)

_Drafted by /audit from the repo, worth a quick human pass. Edit freely: once a line stops matching this draft, later runs treat it as curated and will flag rather than overwrite it._
