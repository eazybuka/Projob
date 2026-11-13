# Prompt: One public provider profile, reachable from every listing

Requested by the owner: the only provider page today is the marketplace store
(`/marketplace/store/:providerId`), and it only shows products. A provider who also teaches courses,
hosts events or consults as a field expert has no page that brings that together, and course, event
and expert pages don't link to the provider at all. Make a profile that any page can open.

## How leading platforms do it

| Platform | Profile | Linked from |
|---|---|---|
| Etsy | Shop page: header (avatar, name, rating, sales, location), items with search and sections, reviews, about | "by ShopName" on every listing and card |
| Udemy | Instructor profile: bio, total students, reviews, all their courses | Instructor name on course page and cards |
| Eventbrite | Organizer profile: upcoming and past events, follower count, contact | "By Organizer" on every event |
| Fiverr / Upwork | Seller profile: trust badges, rating, gigs, reviews, contact | Seller name on every gig |
| Airbnb | Host profile: verified badge, reviews, all their listings | Host block on each listing |

The shared pattern:
1. **One canonical public URL per account**, whatever they sell.
2. **The byline on every listing links to it** (detail pages, and cards where the card isn't itself one big link).
3. **Header with identity and trust signals**: avatar, name, verified badge, rating, what they do.
4. **A section or tab per kind of offering**, showing only the kinds they actually have.
5. **Reviews, Message, Share.**

## What we build

### Route

- New public route **`/providers/:providerId`** (inside `DashboardLayout`, next to the other guest
  pages in `App.tsx`), page `src/page/provider/provider-profile.tsx`.
- **`/marketplace/store/:providerId` redirects** to `/providers/:providerId?tab=products`, so shared
  store links keep working. The store's search and category pills move into the Products tab.
  `provider-storefront.tsx` is deleted.
- Selected tab lives in the URL (`?tab=overview|products|courses|events|consultations`) so it can be
  shared and survives back/forward.

### Data (client-only, no new backend, no PII)

Everything comes from documents guests may already read. The profile **does not read `users/{uid}`**:
guests can't, and it holds email and phone. Signed-in users and guests see the same page.

| Source | Query | Guest rule it satisfies |
|---|---|---|
| Expert | `getDoc(field-experts/{id})` (doc id = uid). A guest gets permission-denied on an unverified expert: treat as "not an expert" | `verified == true` |
| Products | `providerId == id`, `status in [active, out_of_stock]` (same as the store today) | public |
| Courses | `providerId == id`, `status == "published"` | `status == published` |
| Events | `providerId == id`, `status in ["published", "Active"]`; split into upcoming / past on the client by date | status filter |
| Consultation reviews | `consultationReviews` `expertId == id`, `orderBy createdAt desc`, `limit 10` | public |

Each query loads independently with its own try/catch, so one failure doesn't blank the page.
Products keep `onSnapshot` (stock changes); the rest are one-off `getDocs`.

**Identity** comes from a pure helper `resolveProviderIdentity(expert, products, courses, events)` in
`src/lib/provider-profile.ts`:
- name: expert `userName` → product `providerName` → course `providerName` → event `providerName` → "EazyBuka Provider"
- avatar: expert `profileImage` → product `providerProfileImage` → course/event `providerAvatar` → initials avatar
- verified: expert `verified` or any product `providerVerified`
- roles: Seller (products), Instructor (courses), Event host (events), Field expert (verified expert with expertise)
- rating: expert `rating`/`ratingCount` if present, else the products' review-weighted rating
- bio / location: expert `bio` and product `location` if present, otherwise hidden

**Indexes** (`firestore.indexes.json`): `courses (providerId, status)`, `events (providerId, status)`,
`products (providerId, status)` if it isn't already served, `consultationReviews (expertId, createdAt desc)`.

A hook `useProviderProfile(providerId)` in `src/hooks/use-provider-profile.ts` returns
`{ identity, expert, products, courses, upcomingEvents, pastEvents, reviews, loading }`.

### Page layout

- **Header**: cover band, avatar, name, verified badge, role chips ("Seller · Instructor · Event host ·
  Field expert"), rating and review count, location. Actions: **Message** (needs an account, through
  `useRequireAuth`) and **Share** (Web Share, else copy the link).
- **Stats strip**: products, courses, upcoming events, consultations rating. Only the ones that apply.
- **Tabs**, shown only when they have content:
  - **Overview**: about (if there's a bio), then a short row of each kind (4 products, 3 courses,
    3 upcoming events, expertise), each with "See all".
  - **Products**: today's store grid with search and category pills, reusing `ProductCard`.
  - **Courses**: course cards linking to `/courses/:id`.
  - **Events**: upcoming first, past below (muted), linking to `/events/:id`.
  - **Consultations**: fields of expertise, reviews, and a "Request a consultation in <field>" button
    to `/field-experts/<catalogId>`. Experts are matched, not booked directly, so the profile doesn't
    offer "book this expert".
- **Empty state** when nothing public exists (e.g. a guest opening an unverified provider with no
  listings): "This provider has nothing listed yet."
- Mobile first, tabs scroll horizontally, brand accent `#FFDB58`, existing shadcn components.

### Messaging

Move the marketplace conversation code (deterministic `market_<uids>` conversation, currently copied
in `product-details.tsx` and `provider-storefront.tsx`) into `src/lib/provider-chat.ts`
(`openProviderChat(user, provider)` → the message URL). Product details and the profile both use it.
Behaviour is unchanged: same conversation id and fields, same "you can't message your own store" guard.

### Links from everywhere ("by X")

A small `ProviderByline` component (`src/components/provider/provider-byline.tsx`): avatar, name, an
optional caption, and it links to `/providers/:id`. Use it in:
- **Product details**: the existing "Visit store" button goes to the profile.
- **Course details**: the instructor block becomes the byline ("View instructor profile").
- **Event details**: the organiser block becomes the byline ("View organiser profile").
- **Field-expert details** (field page): each top-expert card links to the expert's profile.
- **Cards** (course, event, product): the provider name becomes a link *only* where the card itself
  isn't a single `<Link>`/`<a>` (no nested links). Where it is, the byline is skipped on the card and
  the detail page covers it.

## Tests

- Unit: `resolveProviderIdentity` (name and avatar fallback order, verified from either source, roles,
  rating choice, empty input).
- Unit: the event upcoming/past split.
- Page test (`provider-profile.test.tsx`, Firestore mocked like the other page tests): shows only the
  tabs that have content, `?tab=` selects the tab, guest pressing Message gets the sign-in prompt.
- Route: `/marketplace/store/abc` lands on `/providers/abc?tab=products`.
- `npm run lint`, `npm run test`, `npm run build` in `apps/user`.

## Deploy

1. `firebase deploy --only firestore:indexes` (wait for the indexes to build).
2. User app. No functions or rules changes.

## Not in this change (possible follow-ups)

- **A server-kept `publicProfiles/{uid}` doc** (name, avatar, bio, cover, city, member-since, counts,
  combined rating), written by a Cloud Function from `users` and the listings. That's how the large
  platforms get a rich, fast header without exposing private fields, and it would give every provider
  a bio and cover even if they're not an expert. Worth doing once providers can edit a public bio.
- Follow a provider and get notified of new listings.
- Combined reviews across products, courses and consultations.
- Provider app: a "View my public profile" link.
