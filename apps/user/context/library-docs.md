# Library Docs — EazyBuka (User App)

A practical reference for the libraries this project actually uses: **what each is for here,
the APIs we touch, a canonical snippet, and gotchas**. Versions are from `package.json` (pinned
ranges shown). When an API detail is version-sensitive, verify against the official docs /
context7 before relying on memory — this file captures *how we use them*, not the full api .

Read alongside [architecture.md](./architecture.md) and [code-standards.md](./code-standards.md).

---

## At a glance

| Area            | Library (version)                                   | Role in EazyBuka                                   |
| --------------- | --------------------------------------------------- | ------------------------------------------------ |
| Build/dev       | `vite` 7 + `@vitejs/plugin-react` 5                 | Bundler, dev server, HMR                         |
| PWA             | `vite-plugin-pwa` 1.3 + `workbox-precaching` 7      | Installable app + offline; injects our `sw.ts`   |
| UI runtime      | `react` / `react-dom` 19                            | Component runtime                                 |
| Routing         | `react-router-dom` 7                                | SPA routing + guards                             |
| Backend SDK     | `firebase` 12                                       | Auth, Firestore, Storage, Functions, Messaging   |
| Functions       | `firebase-admin` 13 + `firebase-functions` 7 (v2)   | Matching, payments, notifications (in `/functions`) |
| Payments        | `paystack-api` / `axios` (functions)                | Paystack init + verify                            |
| Styling         | `tailwindcss` 4 + `@tailwindcss/vite`               | Utility CSS                                       |
| UI kit          | shadcn/ui + `@radix-ui/*` / `radix-ui`              | Accessible primitives in `components/ui/`         |
| Class utils     | `clsx` + `tailwind-merge` + `class-variance-authority` | `cn()` + variant styling                      |
| Animation       | `tw-animate-css`                                    | Tailwind animation utilities                     |
| Icons           | `lucide-react` + `react-icons`                      | Iconography                                       |
| Toasts          | `sonner` 2                                          | User-facing notifications                        |
| Forms           | `react-hook-form` 7 + `@hookform/resolvers` + `zod` 4 | Form state + validation                        |
| Maps/geo        | `@react-google-maps/api` 2 (+ `geofirestore`)       | Location pin picker                              |
| Dates           | `date-fns` 4 + `react-day-picker` 9                 | Formatting + calendar                            |
| Tables          | `@tanstack/react-table` 8                           | Orders/list tables                              |
| Carousel        | `embla-carousel-react` + `embla-carousel-autoplay`  | Sliders                                         |
| Theme           | `next-themes` 0.4                                   | Light/dark (via shadcn)                         |
| Email (fn)      | `nodemailer` 7                                       | Transactional email in functions                |
| Images (build)  | `sharp` (dev)                                        | PWA icon generation                             |
| Chat (planned)  | Firestore realtime (`chats` + `messages`)            | 1-to-1 text chat — no third-party SDK (Phase 6) |
| Calling (planned)| `@zegocloud/zego-uikit-prebuilt-call`               | 1-to-1 voice/video; token minted in functions (Phase 6) |

---

## Vite + PWA

**Purpose:** dev server, build (`tsc -b && vite build`), path alias, and PWA packaging.

- Alias `@/ → src/` lives in **both** `vite.config.ts` (`resolve.alias`) and `tsconfig.app.json`
  (`paths`). Keep them in sync.
- Tailwind is wired via the `@tailwindcss/vite` plugin (no PostCSS config).
- **PWA uses `injectManifest`** — we ship our own service worker at `src/sw.ts` so one worker does
  both Workbox precaching **and** FCM background push. `injectRegister: null` because we call
  `registerSW()` ourselves in `main.tsx`. `sw.ts` is excluded from `tsconfig.app.json`.
- Manifest: name **EazyBuka**, `theme_color: '#FFDB58'`, `display: standalone`. Large assets
  (e.g. `Banner.svg`) are `globIgnores`-d to stay under the 2 MiB precache limit.

**Gotcha:** browser env vars must be `VITE_`-prefixed and read via `import.meta.env.VITE_*`.

---

## React Router DOM 7

**Purpose:** all navigation in the SPA. Defined in `src/App.tsx`.

- Structure: `<BrowserRouter>` → `<Routes>` with **layout routes** (`DashboardLayout`,
  `AuthLayout`) wrapping child routes via `<Outlet/>`.
- **Guards** are routes that render `<Outlet/>` conditionally: `ProtectedRoute` (redirect to `/`
  if signed out) and `PublicRoute` (redirect into app if signed in).
- Key hooks used across pages: `useNavigate`, `useParams`, `useSearchParams`, `useLocation`.
- **Passing data between screens:** `navigate(path, { state })` then read `location.state`
  (used from booking → payment summary). Note: state is lost on refresh — anything that must
  survive reload should come from Firestore, not `state`.

```tsx
// Query params (cart flow)
const [params] = useSearchParams();
const cartIds = params.get("cartIds")?.split(",") ?? [];

// Route params (details/tracking)
const { id } = useParams<{ id: string }>();

// Navigate with state
navigate("/services/payment-summary", { state: { requestId, provider, cartItems } });
```

**Gotcha:** child route paths are relative — `path="event:id"` is a bug; it must be
`path="event/:id"` to match `/events/event/:id`.

---

## Firebase (client SDK) — `firebase` 12

**Purpose:** the whole backend from the browser. Initialised **once** in `src/config/firebase.ts`,
which exports `auth`, `db`, `storage`, `functions` (region `us-central1`), `messaging`.

### Auth
Wrapped in `src/context/auth-context.tsx` → `useAuth()` gives `{ user, loading, signIn, signUp,
signOut }`. Email/password only.
```ts
import { onAuthStateChanged, signInWithEmailAndPassword } from "firebase/auth";
```

### Firestore (modular API)
```ts
import { collection, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc,
         query, where, onSnapshot, serverTimestamp } from "firebase/firestore";
import { db } from "@/config/firebase";

// One-shot read
const snap = await getDoc(doc(db, "services-catalog", id));

// Filtered query (always scope user-owned data)
const q = query(collection(db, "cart"), where("userId", "==", user.uid), where("madePayment", "==", false));

// Realtime — return the unsubscribe from useEffect
const unsub = onSnapshot(doc(db, "serviceRequests", reqId), (d) => { /* ... */ });
return () => unsub();

// Create with server time
await addDoc(collection(db, "serviceRequests"), { ...data, createdAt: serverTimestamp() });
```
**Conventions:** camelCase fields; `serverTimestamp()` for `createdAt`/`updatedAt`; realtime for
match/tracking screens; never poll in a loop.

### Callable Functions
```ts
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase";

const fn = httpsCallable<{ reference: string }, { success: boolean }>(functions, "verifyPayment");
const { data } = await fn({ reference });
```
Type the generics instead of casting `as any`. Callable errors arrive as thrown errors — catch
and `toast.error`.

### Cloud Messaging (FCM)
`src/services/fcmServices.ts`: `getToken(messaging, { vapidKey, serviceWorkerRegistration })`
saves the token to `users/{uid}.fcmToken`; `onMessage` handles foreground pushes (shows a sonner
toast + a browser `Notification`). Reuses the PWA service worker (`navigator.serviceWorker.ready`)
— we do **not** register a second worker.

**Gotcha:** the web config and `VAPID_KEY` are currently hardcoded; the web API key is not secret,
but prefer `VITE_*` env vars going forward.

---

## Firebase Cloud Functions (v2) — `/functions`

**Purpose:** all trusted server logic (matching, payments, order creation, notifications,
schedulers). TypeScript, Node 24, Admin SDK (bypasses security rules).

- Triggers: `onDocumentCreated`, `onDocumentUpdated` (Firestore), `onSchedule` (cron), `onCall`
  (callable). Region `us-central1`; scheduler timezone `Africa/Lagos`.
- Logging via `firebase-functions/logger`. Secrets via `{ secrets: ["PAYSTACK_SECRET_KEY"] }`.
- `admin.firestore().settings({ ignoreUndefinedProperties: true })`.
- Patterns to preserve: **try/catch + log**, **idempotent verification** (reuse stored
  `orderId`/`bookingId`), **auto-prune dead FCM tokens**, **origin allowlist** for Paystack callback.

```ts
export const verifyPayment = onCall({ region: "us-central1", secrets: ["PAYSTACK_SECRET_KEY"] },
  async (request) => {
    if (!request.auth) throw new Error("User must be authenticated");
    // verify → update request → create order (idempotent) → notify → clear cart
  });
```
Build before deploy: `cd functions && npm run build`. Deploy: `firebase deploy --only functions`.

---

## Paystack (in functions)

**Purpose:** payment init + verify for services and consultations. **Only ever called from Cloud
Functions** with the `PAYSTACK_SECRET_KEY` secret — the key never reaches the client.

- Currency **NGN**, amounts in **kobo** (`amount * 100`).
- Init returns `authorization_url` → client does `window.location.href = url`.
- References encode the type: service = `{requestId}_{ts}`, consultation = `consultation_{...}`.
  `/payment/callback` routes by that prefix to the right verify function.
- `callback_url` is built by `resolveCallbackUrl(origin)` against an allowlist (open-redirect safe);
  the client passes `window.location.origin`.

---

## Tailwind CSS 4 + shadcn/ui

**Purpose:** styling and accessible UI primitives.

- Tailwind 4 via the Vite plugin; theme tokens/CSS variables live in `src/index.css`.
  shadcn config (`components.json`): style **new-york**, base color **neutral**, `cssVariables: true`,
  icon library **lucide**, `rsc: false`.
- Primitives live in `src/components/ui/*` (Button, Card, Dialog, Sidebar, Calendar, Table, etc.),
  built on `@radix-ui/*`. Import via `@/components/ui/...`.
- **`cn()` helper** (`@/lib/utils`) merges classes with `clsx` + `tailwind-merge`. Variants use
  `class-variance-authority`. `tw-animate-css` supplies animation utilities.
- **Brand accent `#FFDB58`** (mustard). Prefer primitives + tokens over ad-hoc markup/raw hex.

```tsx
import { cn } from "@/lib/utils";
<Button className={cn("w-full", inCart && "bg-green-600")}>Add Service</Button>
```

**Adding a component:** use the shadcn CLI so it lands in `components/ui` with the project's config;
don't hand-copy.

---

## sonner (toasts)

**Purpose:** all user-facing success/error/info messages. `<Toaster/>` is mounted once in `App.tsx`.
```ts
import { toast } from "sonner";
toast.success("Service added to cart!");
toast.error("Failed to submit request. Please try again.");
```
Standard: toast the human message, `console.error` the raw detail. Also used by the FCM foreground handler.

---

## react-hook-form + zod

**Purpose:** form state + schema validation (`@hookform/resolvers/zod`). Validate before writing to
Firestore / calling a function; show inline errors + a submit toast on failure.
```ts
const form = useForm<Values>({ resolver: zodResolver(schema) });
```
Pair with the shadcn `Form` primitives in `components/ui/form.tsx`.

---

## @react-google-maps/api (+ geofirestore)

**Purpose:** the **LocationPicker** (`src/components/location-picker.tsx`) — a draggable map pin the
user confirms as their service location. This confirmed lat/lng is what feeds provider distance
matching (auto-geolocation is treated as approximate).

- Exposes a `PickedLocation` ({ latitude, longitude, address }) via `onChange`.
- **Distance is computed with a hand-rolled haversine** in `services/services.ts` and in the Cloud
  Function (`MAX_DISTANCE_KM = 10`), **not** `geofirestore` — `geofirestore` is installed but not the
  active matching path. Don't assume geo-queries; matching scans providers and filters by computed km.

**Gotcha:** needs a Google Maps API key (env). Keep map usage inside the picker component.

---

## Supporting libraries

- **lucide-react** — primary icons (`<Loader2 className="animate-spin"/>`, `Star`, `MapPin`, …).
  **react-icons** (`fa`, `fa6`, `ri`) — also used, e.g. header search/menu icons. Either is fine;
  match the file you're in.
- **date-fns 4** — date formatting/manipulation. **react-day-picker 9** — backs the shadcn
  `Calendar` used in consultation booking (date selection, `disabled` past dates).
- **@tanstack/react-table 8** — headless tables for order/list views (columns in `src/lib/column.tsx`).
- **embla-carousel-react** (+ `-autoplay`) — carousels/sliders (backs the shadcn `carousel`).
- **next-themes** — light/dark theming plumbing used by shadcn primitives (e.g. sonner theme).
- **nodemailer 7** — transactional email from Cloud Functions.
- **sharp** (dev) — generates PWA icon sizes at build/tooling time (see `scripts/`).

---

## Messaging & Calling (Phase 6 — planned, not yet installed)

> **Decision (2026-07-24):** text chat on **native Firestore** (no third-party chat SDK);
> voice/video calling on **ZEGOCLOUD**. See architecture.md → *Feature 3* and build-plan Phase 6.

### Text chat — Firestore (no new dependency)
Reuse the Firebase 12 modular API already in the app. Deterministic thread id keeps it idempotent.
```ts
import { collection, doc, addDoc, onSnapshot, query, orderBy, serverTimestamp } from "firebase/firestore";
import { db } from "@/config/firebase";

const chatId = [uidA, uidB].sort().join("_");                  // stable, no duplicate threads

// realtime message stream — return the unsubscribe from useEffect
const q = query(collection(db, "chats", chatId, "messages"), orderBy("createdAt", "asc"));
const unsub = onSnapshot(q, (snap) => { /* setMessages(...) */ });
return () => unsub();

// send (optimistic); notifyOnNewMessage (Cloud Function) rolls up lastMessage/unread + FCM
await addDoc(collection(db, "chats", chatId, "messages"), {
  senderId: user.uid, text, readBy: [user.uid], createdAt: serverTimestamp(),
});
```
**Conventions:** `serverTimestamp()` for `createdAt`; `onSnapshot` for realtime; never poll.
Restrict `chats/{chatId}` read/write to the two `participants` in `firestore.rules`.

### Voice/video — `@zegocloud/zego-uikit-prebuilt-call`
Prebuilt 1-to-1 call UI. **AppID** is public (client env); **ServerSecret** is a Functions secret
used only to mint the kit token server-side — it must never reach the browser.
```ts
// client — get token from our callable, then start the call
import { ZegoUIKitPrebuilt } from "@zegocloud/zego-uikit-prebuilt-call";
import { httpsCallable } from "firebase/functions";
import { functions } from "@/config/firebase";

const getToken = httpsCallable<{}, { token: string }>(functions, "getZegoToken");
const { data } = await getToken({});
const kit = ZegoUIKitPrebuilt.create(data.token);   // token bound to appID + this uid on the server
// kit.joinRoom({ container, scenario: { mode: ZegoUIKitPrebuilt.OneONoneCall }, ... })
```
**Gotchas:** ship `VITE_ZEGO_APP_ID` (public) + `ZEGO_SERVER_SECRET` (Functions secret, never
`VITE_`-exposed). Free tier ~10k min/month. Ringing when the recipient is backgrounded/closed goes
through the **existing FCM** pipeline (combined `sw.ts`). Verify SDK APIs against ZEGOCLOUD docs /
context7 before wiring — the call-kit surface is version-sensitive.

---

## When to reach for docs

- **Version-sensitive** things (React Router 7 data APIs, Tailwind 4 config, Firebase 12 modular
  imports, Paystack params) → check official docs / context7; don't guess.
- **Project-specific "how do we do X here"** → this file + read the real usage in the referenced
  source files. The codebase is the source of truth for our patterns.
