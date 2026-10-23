# Code Standards — EazyBuka (User App)

Implementation rules and conventions for this repo. Follow these in every session to prevent
pattern drift. Read alongside [architecture.md](./architecture.md) and
[build-plan.md](./build-plan.md).

> **Reality check.** This is a **Vite + React 19 SPA** with a **Firebase** backend — not
> Next.js, not InsForge, no server components, no agents. Some existing files pre-date these
> standards and break a few of them (noted inline as ⚠️ **known deviation**). New and edited
> code should follow the standard; don't mass-refactor untouched files unless asked.

---

## Engineering Mindset

- **Think before implementing** — understand what and why before writing code. Verify against
  the context docs; never assume.
- **Scope is sacred** — build only what the current task needs. Don't gold-plate.
- **One thing at a time** — finish a feature before starting the next.
- **Every change must be verifiable** — if you can't see or test it after implementing, it's incomplete.
- **Clean over clever** — readable code a junior can follow beats a slick abstraction.
- **Failures are expected** — wrap Firestore/network/callable calls in try/catch; surface a
  human message via `toast`, log the detail to `console`. Never let one failure crash a flow.
- **Match the surrounding file** — mirror its imports, naming, and idiom over imposing a new style.

---

## Stack (authoritative)

| Concern        | Tool                                                        |
| -------------- | ----------------------------------------------------------- |
| Build / dev    | Vite 7 (`npm run dev`, `npm run build` = `tsc -b && vite build`) |
| UI             | React 19 (function components + hooks only)                 |
| Language       | TypeScript ~5.9, `strict: true`                             |
| Routing        | React Router DOM 7 (`BrowserRouter`, nested routes, guards) |
| Backend        | Firebase — Auth, Firestore, Storage, Cloud Functions, FCM   |
| Server logic   | Cloud Functions v2 (Node 24, TS) in `/functions`            |
| Payments       | Paystack (inside Cloud Functions only)                      |
| UI kit         | shadcn/ui (new-york) + Radix + Tailwind CSS 4               |
| Forms          | react-hook-form + zod (`@hookform/resolvers`)               |
| Toasts         | sonner (`import { toast } from "sonner"`)                   |
| Icons          | lucide-react (primary) + react-icons (fa/fa6/ri)            |
| Maps           | `@react-google-maps/api`                                    |

---

## TypeScript

- `strict` is on, plus `noUnusedLocals` / `noUnusedParameters` — unused vars/params fail the
  build. Prefix a deliberately-unused binding with `_` (e.g. `const [_, setExpert] = …`).
- **`verbatimModuleSyntax` is on** → import types with `import type { X } from "..."` (or
  `import { type X }`). A plain type import will fail to compile.
- **Avoid `any`.** Prefer precise types; use `unknown` + narrowing at boundaries. ⚠️ **Known
  deviation:** existing code uses `any` freely (`userData: any`, `catch (e: any)`, `as any` on
  callable results). Don't add new `any`; when you touch such code, type it properly if cheap.
- Type callable-function results with an explicit shape instead of `as any`:
  ```ts
  const initFn = httpsCallable<Req, { success: boolean; authorization_url: string }>(functions, "initializePayment");
  ```
- `const` by default; `let` only when reassigned.
- `interface` for object/prop shapes (matches current code, which uses `interface` throughout);
  `type` for unions/aliases. Define them in the file that uses them; promote to
  `src/interface/interface.ts` only when shared across files.
- Async functions handle their own errors — no floating promises.

---

## File & Folder Naming

- **Folders:** kebab-case — `field-expert`, `services`, `order`.
- **All `.tsx`/`.ts` files: kebab-case** — `book-service.tsx`, `service-details.tsx`,
  `protected-route.tsx`, `use-get-consultation.tsx`. This is the project convention (shadcn
  defaults + existing pages). Do **not** introduce PascalCase filenames.
  - ⚠️ **Known deviation:** `src/page/order/consultation details.tsx` has a space in its name —
    rename to `consultation-details.tsx` when that file is next worked on (update the import in `App.tsx`).
- **Exports:**
  - **Pages / route screens / route guards → `export default`** (e.g. `export default BookServicePage`). This matches `App.tsx`'s default imports.
  - **Hooks, `lib/` helpers, `services/` functions, `components/ui/*` → named exports**
    (`export const useConsultations`, `export function Button`).
- **One primary component per file.** Small private sub-components used only within a page may
  live in the same file (see `consultation-match-result.tsx`).
- Pages live under `src/page/<feature>/`; shared primitives under `src/components/ui/`.

---

## Path Aliases & Imports

- Alias `@/` → `src/` (configured in `vite.config.ts` **and** `tsconfig.app.json`). Use it;
  never climb more than one relative level.
  ```ts
  import { Button } from "@/components/ui/button";
  import { db, functions } from "@/config/firebase";
  import { useAuth } from "@/context/auth-context";
  ```
- `allowImportingTsExtensions` is on, so existing imports include the extension
  (`"@/components/ui/button.tsx"`). Be consistent **within a file** with what's already there;
  extensionless is fine for new files.
- shadcn aliases (from `components.json`): `components → @/components`, `ui → @/components/ui`,
  `utils → @/lib/utils`, `lib → @/lib`, `hooks → @/hooks`.

---

## Component Structure

```tsx
// 1. External imports (react, router, firebase, libs)
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";

// 2. Internal imports (@/…)
import { Button } from "@/components/ui/button";
import { db } from "@/config/firebase";
import { useAuth } from "@/context/auth-context";

// 3. Types / interfaces (local unless shared)
interface Props { id: string }

// 4. Component — state → derived values → handlers → JSX
function ServiceDetails({ id }: Props) {
  const { user } = useAuth();
  const navigate = useNavigate();
  // ...
}

export default ServiceDetails;
```

- No `"use client"` / `"use server"` directives — this is a client SPA. Remove any that appear.
- **Styling via Tailwind classes.** Prefer shared `components/ui` primitives over ad-hoc markup.
  - ⚠️ **Known deviation:** `consultation-match-result.tsx` uses large inline `style={{…}}`
    objects. Acceptable to leave, but new screens should use Tailwind + shadcn.
- **Brand accent is `#FFDB58`** (mustard). It appears as literal hex across the codebase and in
  the PWA manifest/theme. When practical, prefer a token/utility over scattering raw hex.

---

## Firebase — Client Usage

- **Single init.** `src/config/firebase.ts` is the only place Firebase is initialised. Always
  import `auth`, `db`, `storage`, `functions`, `messaging` from there — never call
  `getFirestore()`/`getAuth()` ad hoc (a couple of files do; don't copy that).
- **Firestore (modular SDK):**
  ```ts
  import { collection, doc, getDoc, addDoc, onSnapshot, serverTimestamp, query, where } from "firebase/firestore";
  ```
  - Use `serverTimestamp()` for `createdAt`/`updatedAt`.
  - **Realtime UX uses `onSnapshot`** (booking match, order tracking). Always return the
    unsubscribe from `useEffect`. Don't poll in a loop.
  - **Scope every query to the current user** where the data is user-owned
    (`where("userId", "==", user.uid)`), except the deliberate cross-user reads matching needs.
- **Auth:** consume via `useAuth()` (from `@/context/auth-context`). Don't read `getAuth().currentUser`
  in components when the context is available.
- **Callable functions:**
  ```ts
  import { httpsCallable } from "firebase/functions";
  import { functions } from "@/config/firebase";
  const fn = httpsCallable<Req, Res>(functions, "verifyPayment");
  const { data } = await fn({ reference });
  ```
- **Never do privileged work on the client** — payments, order creation, cross-user writes, and
  matching are Cloud Functions only. `orders`, `payments`, `wallets` are backend-write.

---

## Cloud Functions (`functions/src/index.ts`)

- **v2 API + `logger`:** `onDocumentCreated`, `onDocumentUpdated`, `onSchedule`, `onCall`;
  `import * as logger from "firebase-functions/logger"`. Region **`us-central1`**,
  timezone `Africa/Lagos` for schedulers.
- Every function is wrapped in try/catch; log with `logger.error("❌ name error:", err)`.
  `onCall` functions throw `new Error(message)` on failure (surfaced to the client).
- **Secrets, not literals:** `PAYSTACK_SECRET_KEY` via `{ secrets: [...] }`. Never hardcode keys.
- **Payments are idempotent** — reuse the stored `orderId`/`bookingId` on repeat verification.
- Firestore is configured with `ignoreUndefinedProperties: true`; still avoid writing `undefined`.
- Status/paymentStatus vocabularies are fixed — see the status machines in architecture.md.
  Use **camelCase** field names (`paymentStatus`, not `payment_status`).
- After editing, `cd functions && npm run build` must pass before deploy.

---

## Error Handling

- No empty catch blocks — always log or handle.
- **User-facing errors → `toast.error("human message")`** (sonner). Never surface raw
  `error.message` from a low level to the user; log the raw detail to `console.error`.
- Prefix console logs with context, e.g. `console.error("BookService:", err)`.
- Callable errors: `throw new Error("...")` server-side; client catches and toasts.

---

## Forms & Validation

- Use **react-hook-form** with a **zod** schema via `@hookform/resolvers/zod`. Validate before
  writing to Firestore or calling a function. Show inline field errors + a toast on submit failure.

---

## Environment & Secrets

- **Frontend (Vite):** browser env vars must be prefixed `VITE_` and read via
  `import.meta.env.VITE_*`. Never put a server secret in a `VITE_` var.
- **Functions:** `functions/.env` + Firebase secrets (`PAYSTACK_SECRET_KEY`,
  `ALLOWED_ORIGINS`/`APP_URL`).
- ⚠️ **Known deviations to migrate:** the Firebase web config is currently hardcoded in
  `src/config/firebase.ts`, and the FCM `VAPID_KEY` is hardcoded in `services/fcmServices.ts`.
  The web API key is not secret (fine to ship), but both should move behind `VITE_*` env vars for
  cleanliness/multi-env. **Never hardcode the Paystack secret or any server secret anywhere.**

---

## Constants (single source of truth)

Define shared magic values once and import them — never re-hardcode:
- `MAX_DISTANCE_KM` (provider proximity), payment timing, `DEMO_MODE` → in `functions/src/index.ts`.
- Fee constants (`VAT_PERCENTAGE`, `TRANSPORT_BASE`, `TRANSPORT_PER_KM`) currently live in
  `payment-summary.tsx`. If reused, promote to a shared module rather than duplicating.
- ⚠️ `DEMO_MODE = true` compresses payment timers — must be `false` for production.

---

## Comments

- Comment the **why**, not the what. The codebase already uses good "why" comments (e.g. why the
  provider query filters in code rather than the query). Keep that style.
- No committed `TODO:` litter — capture follow-ups in [build-plan.md](./build-plan.md) or the
  known-gaps notes instead.

---

## Dependencies

Before adding a package, check: does shadcn/ui already cover it? Is there a small native/existing
solution? Prefer what's already here. Current key deps (see `package.json`):

- **Firebase:** `firebase` (client), `firebase-admin` + `firebase-functions` (functions)
- **Routing:** `react-router-dom`
- **UI:** `@radix-ui/*`, `radix-ui`, `class-variance-authority`, `clsx`, `tailwind-merge`,
  `tailwindcss`, `tw-animate-css`, `lucide-react`, `react-icons`, `sonner`, `embla-carousel-*`,
  `@tanstack/react-table`, `react-day-picker`
- **Forms:** `react-hook-form`, `@hookform/resolvers`, `zod`
- **Maps/geo:** `@react-google-maps/api`, `geofirestore` (note: distance is currently computed
  with a hand-rolled haversine in `services/services.ts`, not geofirestore)
- **Dates:** `date-fns`
- **PWA:** `vite-plugin-pwa`, `workbox-precaching`
- **Email (functions):** `nodemailer`; **Payments (functions):** `paystack-api`/`axios`

Do not install anything new without a clear reason — and add it to this list when you do.

---

## Invariants (never violate)

1. Firebase is initialised **once** in `src/config/firebase.ts`; import from there.
2. No secrets or privileged writes on the client. Money, orders, matching, cross-user writes → Cloud Functions.
3. `orders` / `payments` / `wallets` are backend-write; the client reads only.
4. Realtime via `onSnapshot`; always unsubscribe on cleanup.
5. Field names are **camelCase** and match the status machines in architecture.md
   (`paymentStatus`, `unpaid`/`paid`).
6. Payment verification stays idempotent.
7. Filenames are kebab-case; pages default-export, hooks/ui named-export.
8. Prices are system-defined (catalog price + fixed VAT + transport formula) — never client-set.
