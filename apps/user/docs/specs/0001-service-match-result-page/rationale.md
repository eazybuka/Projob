# 0001 · Rationale — Move service provider matching to a dedicated match result page

Decision history for [index.md](./index.md). This is not build input.

## Context

The two core features of the app, on demand services and expert consultations, share almost the same
matching idea: create a request, notify matching people nearby, then wait in real time for one to
accept. The consultation side already presents this well. It navigates to a dedicated route keyed by
the request id, listens with `onSnapshot`, and renders clear full page states (searching, matched,
none found, error). The service side does the same work trapped inside a modal on the booking form:
it keeps the matched provider only in component memory, shows a compact card, and hands everything to
the payment page through in memory router state.

That gap causes real problems. The modal cannot be linked to or refreshed; a reload loses the match.
The payment page reads the provider and totals purely from router state, so a refresh there throws
the user back to the services list. The transport fee depends on how far the provider is, but the
accept step never records that distance on the request, and the booking page even reads a field
(`acceptedByDistance`) that is never written, so the fee quietly falls back to the base amount. The
same file also writes the payment status field in the wrong shape (`payment_status: "pending"`, which
every Cloud Function ignores because they read `paymentStatus`) and, when a user has no saved
location, redirects to `/profile/settings`, a route that does not exist in the router.

The request document already denormalizes the accepted provider's name, phone, email, photo, and
rating (the accept Cloud Function copies them onto the request). So most of what a full page needs is
already on the request; the flow, not the data, is what needs to change. Not deciding leaves two
diverging experiences for one concept, a fragile payment handoff, and a transport fee that is usually
wrong.

## Options considered

### Option 1: Dedicated match result route, mirror the expert flow, provider appropriate content

Create `/services/match-result/:id` as a full page that listens on the request and renders waiting,
matched, no providers, and error states, built with shadcn and Tailwind. Refactor the payment page to
load the request by id. Add the missing distance to the request in the accept function.

**Pros**:
- One consistent matching experience across services and experts.
- URL addressable and refresh safe (both the match page and the payment page survive a reload).
- Fixes the transport fee at its root by recording the real distance once, on the server.
- Room for a richer, clearer result than a modal allows (services list, map, arrival time).

**Cons**:
- More surface to build and keep in step with the expert flow (two pages, not one shared component).
- Adds one extra Firestore read (the provider user doc, for map coordinates and review count).

### Option 2: Keep the dialog, just make it richer

Leave the match inside the modal on `book-service.tsx` and improve its card.

**Pros**:
- Smallest change; no new route, no payment page refactor.

**Cons**:
- Still not linkable or refresh safe; a reload still loses the match and breaks payment.
- Leaves the two features visually and structurally different, the exact thing this asks to fix.
- Does nothing for the wrong transport fee or the fragile router state handoff.

### Option 3: One shared match component for both services and experts

Extract a single component both flows render.

**Pros**:
- Least duplication in theory.

**Cons**:
- The expert page is written in inline styles and emoji cards (a known deviation from your standard);
  merging would either drag that style into services or force a risky rewrite of a working page.
- Providers and experts show different content (no courses or consultations for a provider), so much
  of the "shared" component would be conditionals. Higher risk for little gain right now.

## Rationale

The forces from Context point one way. The pain is not the data (the request already carries the
accepted provider), it is that the flow lives in a modal that cannot be linked, refreshed, or grown.
Option 2 leaves every one of those problems in place. Option 3 sounds tidy but the two result views
genuinely differ (a provider has no courses or consultations), and the expert page's inline style is a
known standards deviation, so sharing would spread that debt or force a rewrite of working code. The
build approach on record is none, so this is planned as safe, incremental slices (default end to end
thinking): an additive server field first, then the new page beside the old modal, then flip the entry
point and remove the modal last, so the app keeps working at every step.

Building the new page in shadcn and Tailwind (not copying the expert page's inline styles) follows the
project standard in `code-standards.md`; matching the field expert flow means matching its structure
and states, not its styling debt. Distance is recorded once on the server (the accept function already
knows it from the matched booking) so the displayed arrival time and the charged transport fee can
never drift apart.
