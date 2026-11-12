# Prompt: Guest browsing with sign-in prompts on actions

## Goal

The client wants visitors to land on the dashboard and browse without an account, and only be asked
to sign in or sign up when they take an action (add to cart, buy a ticket, enrol, book, message).
This is the pattern used by Jumia, Amazon, Airbnb, Udemy and Eventbrite. The owner approved steps 1–4
of the plan ("go ahead with steps 1-4"). The guest cart on the device (step 5) is out of scope.

## What already works

- `useDashboardSummary`, the cart and the wishlist return early when `user?.uid` is missing.
- `PublicRoute` and the sign-in/sign-up pages send people back to `state.from` after signing in.
- Logged-out visitors can already read `products`, `product_categories`, `product_reviews`,
  published `courses`, `marketplace_coupons` and `platform_settings/marketplace`.
- `field-experts` docs carry `userName` and `profileImage`, so expert pages never need `users/{id}`.

## 1. Firestore rules (`/firestore.rules`)

Open only what the guest pages read, and only the documents that are already public. Rules are not
filters, so each guest query must filter on the same field the rule checks.

| Collection | New read rule | Client query change |
|---|---|---|
| `events/{id}` | `isSignedIn() \|\| resource.data.status in ['published', 'Active']` | `getPublishedEvents` adds `where("status", "in", ["published", "Active"])` (also stops loading drafts for signed-in users) |
| `field-experts/{id}` | `isSignedIn() \|\| resource.data.verified == true` | none: the list and detail queries already filter `verified == true` |
| `services-catalog/{id}` | `if true` (admin-written catalogue of fields) | none |
| `consultationReviews/{id}` | `if true` (public reviews; backend-written) | none |
| `public_stats/expertDirectory` | `if true` (counts only) | none |

Not opened: `users` (email, phone, location), `services` and `reviews` (the services feature is off
for launch; the routes stay protected), and everything holding orders, money or messages.

Known exposure: a verified expert's `field-experts` doc includes `amountEarned`. Any signed-in user
can read it today, so this adds no new class of reader, but it should move to a private doc later.
Flag this in the final summary; don't change it here.

## 2. Routing (`src/App.tsx`)

- Auth pages move under `PublicRoute` at `/sign-in`, `/sign-up`, `/forgot-password`.
- `/` redirects to `/dashboard`.
- New `GuestRoute` shell (no guard) renders `DashboardLayout` for:
  `/dashboard`, `/marketplace` (index, `search`, `product/:id`, `store/:providerId`),
  `/events` (index, `:id`), `/courses` (index, `:id`), `/field-experts` (index, `:id`).
- Stays under `ProtectedRoute`: `/cart`, `/marketplace/checkout`, `/marketplace/wishlist`,
  `/events/checkout/:id`, `/field-experts/book-consultation|message-expert|match-result/:id|consultation-call`,
  all of `/services`, `/payment/callback`, `/order(s)`, `/bookings`, `/notifications`, `/messages`,
  `/wallet`, `/settings`, `/promote`, and the course player, exam and certificate pages.
  (`/verify-certificate/:id` and `/promote/join` keep their current public routes.)
- `ProtectedRoute` redirects to `/sign-in` and keeps the full location (pathname + search).
- Sign-in, sign-up and `PublicRoute` return to `from.pathname + from.search`.
- Update every `navigate("/")` meant as "go to sign-in" to `/sign-in`: sign-up's links,
  forgot-password, promoter-join, and the sign-out handlers in the header, sidebar and settings.
  Brand-logo clicks on auth pages go to `/dashboard`.

## 3. Sign-in prompt (`useRequireAuth` + `AuthPromptDialog`)

- `src/context/auth-prompt-context.tsx`: provider with `promptSignIn({ reason, resume? })` and one
  `<AuthPromptDialog>` (shadcn Dialog). It shows the reason ("Sign in to buy tickets") and two
  buttons: **Sign in** → `/sign-in`, **Create free account** → `/sign-up`, both carrying
  `state.from` = current pathname + search.
- `src/hooks/use-require-auth.ts`: `requireAuth(action, opts)` runs `action` when signed in,
  otherwise opens the prompt. Returns `boolean` so callers can bail out.
- Sign-in stays on the full sign-in/sign-up pages. Reproducing the Google, OTP and
  account-type checks inside a popup would duplicate fragile logic.
- After sign-in the visitor returns to the same page. **Add to cart** and **Save** also finish on
  their own: the cart and wishlist contexts store the pending item in `sessionStorage`
  (`eb.pendingAction`) and apply it once `user.uid` appears, then clear it.
  Other actions (buy ticket, enrol, book, message) return to the page so the visitor taps once more.

Gate these actions:
- `cart-context.addToCart` and `wishlist-context.toggleWishlist`: replace the "Please login" toast
  with the prompt. This covers ProductCard, product details and the course cart in one place.
- Product details: Buy now / chat with seller. Storefront: chat with store.
- Event details: Get tickets / Register (before navigating to checkout).
- Course details: Enrol / Start learning.
- Field-expert details: Request consultation / Message expert.
- Header icons for messages, orders, wishlist and cart, plus the sidebar's account-only links.

## 4. Guest UI

- **Header (`DashboardHeader`):** when there is no user, show **Sign in** (ghost) and **Sign up**
  (mustard `#FFDB58`) in place of the avatar menu, and hide the wallet balance and notification bell.
  Every listener is already guarded by `user?.uid`.
- **Sidebar (`AppSidebar`):** account-only links (Saved Items, Orders, Messages, Notifications, Cart,
  Wallet, Settings) show a lock icon for guests and open the prompt. Replace the footer user card with
  sign-in/sign-up buttons.
- **Dashboard (`home.tsx`):** for guests, swap `DashboardHero` / `NextSteps` / `UpcomingSchedule`
  for a `GuestWelcome` card (headline, three value points, Create account / Sign in) and keep the
  public sections. Check `community-reviews` (it queries `orders` and `reviews`) and hide its
  signed-in-only parts for guests.
- **Storefront:** `users/{providerId}` fails for guests, and the existing catch leaves the profile
  empty. Fall back to the store name from the first product's `providerName`.
- **Robustness:** check every public page while logged out. No permission-denied toasts and no
  crashes from `user!`.

## Checks

- `npm run build`, `npm run lint`, `npm test` in `apps/user`.
- Rules: `firebase emulators:exec` against `firebase.rules-test.json` if the existing rules tests
  cover these collections. At minimum, deploy-validate with
  `firebase deploy --only firestore:rules --dry-run`.
- Manual, logged out: `/` → dashboard; browse marketplace, product, store, events, event, courses,
  course, experts, expert. Add to cart → prompt → sign in → back on the product, item in cart.
  `/wallet` → `/sign-in` → back on `/wallet` after login.
- Manual, logged in: dashboard unchanged, sign-out lands on `/sign-in`.
