# Prompt: public "Become a promoter" page and entry points (spec 0007 §4.1)

## Goal

The owner found the promoter programme too hard to find: "looks like the page is hiden then how do
teh genral public get access to be thrid aprties", then "yes please" to a public landing page,
links to it, and keeping the return path through sign-up.

Today the only way in is the account menu's "Promoter Dashboard" (`/promote`), which needs a login.
A signed-out visitor to `/promote` is sent to sign-in and returned afterwards (`state.from`), but
the sign-in ↔ sign-up links drop that state and sign-up always ends on `/dashboard`, so a new user
who signs up never reaches the application form.

Spec 0007 §4.1 already names `/promote/join` as the "Become a promoter" page, so that becomes the
public, shareable URL. `/promote` (apply form or dashboard) stays behind the login.

## Changes

### 1. `src/page/promote/promoter-join.tsx` (new, default export)
- Public page, no `DashboardLayout` (that shell needs a signed-in user). Own simple header with
  `BrandLogo` (click → `/`), mobile-first, brand accent `#FFDB58`.
- Sections, static copy only (no Firestore reads; `platform_settings/promoters` needs a login):
  - Hero: "Earn by sharing products you like", one line on what a promoter is, primary CTA.
  - How it works, 4 steps: apply → we review → get your code and link → earn on delivered orders.
  - Who can join: anyone; customers and providers too, but providers never on their own products.
  - Short facts: commission is set by each seller per campaign; paid only on delivered orders after
    a short hold; withdraw to a Nigerian bank account. No hard-coded percentages or amounts.
  - Closing CTA.
- CTA, using `useAuth()`:
  - Signed in → `navigate("/promote")`, label "Go to my promoter page".
  - Signed out → primary "Apply now" → `navigate("/sign-up", { state: { from: { pathname: "/promote" } } })`;
    secondary "I already have an account" → `navigate("/", { state: { from: { pathname: "/promote" } } })`.
- `useAuth().loading` shows `BrandLoader` rather than flashing the wrong CTA.

### 2. `src/App.tsx`
- Add `/promote/join` → `<PromoterJoinPage />` as a top-level route **outside** both
  `PublicRoute` and `ProtectedRoute`, so it works signed in or out (like `/verify-certificate/:id`).
- Remove the nested `join` → `Navigate to="/promote"` child under `/promote`.
- Import it the same way the neighbouring pages are imported.

### 3. Keep the return path through sign-up
- `src/page/auth/sign-in.tsx`: the two `<Link to="/sign-up">` pass `state={location.state}` along.
- `src/page/auth/sign-up.tsx`: read `from` exactly as sign-in does
  (`location.state?.from?.pathname || "/dashboard"`), use it in place of the two
  `navigate("/dashboard", …)` calls after permissions are finished or skipped, and pass
  `state={location.state}` on the two `<Link to="/">` back to sign-in.
- `PublicRoute` already honours `state.from` once the profile exists, so no change there.

### 4. Entry points
- Sign-in and sign-up pages: one small line under the existing "Don't have an account? / Already
  have an account?" footer: "Want to earn by sharing products? **Become a promoter**" → `/promote/join`.
- `src/page/marketplace/marketplace-home.tsx`: a second callout under the seller one, same styling:
  "Earn commission sharing products" → `/promote`.
- Account menu "Promoter Dashboard" stays as is.

## Out of scope
- Any backend, rules or admin changes. Approval stays manual.
- Live commission numbers on the public page (would need a public settings read).

## Checks
- `npm run build`; lint the touched files.
- Signed out: `/promote/join` loads without a redirect and renders well at 375px width.
- Signed out → "Apply now" → sign up with a new account → finish or skip permissions → lands on
  `/promote` showing the application form.
- Signed out → "I already have an account" → sign in → lands on `/promote`.
- Signed out on sign-in → "Sign up" link → sign up → lands on `/promote` when started from
  `/promote/join`, and on `/dashboard` for a plain sign-up (no regression).
- Signed in: `/promote/join` shows "Go to my promoter page" → `/promote`.
- Marketplace home shows the promoter callout and it opens `/promote`.
