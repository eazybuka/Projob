# Prompt: A server-kept public profile for every provider (bio, cover, city, member since)

Follow-up to `provider-public-profile.md`. Requested by the owner after the provider profile page
shipped: headers are thin for providers who aren't verified experts.

## Problem

The profile page (`/providers/:id`) builds the header only from public documents: the verified expert
profile and the name and photo copied onto products, courses and events. That leaves a gap:

- **Providers can't write a bio, cover photo or city at all.** The provider app's Settings → Profile
  edits first and last name, the photo (`users/{uid}.photoURL`, `users/{uid}/profile-photo` in Storage)
  and the store name (`businessName`, `lib/store-name.ts`). Only verified experts have a `bio`, and it
  comes from their expert application.
- **`users/{uid}` can't be the public source.** Guests can't read it, and it holds email, phone,
  gender, the exact GPS `location`, KYC status and referral data. Rules can't hide single fields.
- **No "member since".** `users.createdAt` exists but isn't public.

## How the large platforms do it

Etsy, Airbnb, Fiverr and Udemy keep a **separate public profile object** apart from the account. The
owner edits a few fields in settings (bio, cover, location, display name), the platform adds what it
vouches for (verified badge, member since, ratings), and visitors only ever read the public object.

## Plan

### 1. Provider app: "Public profile" in Settings → Profile

New card under the store name, saved to **`users/{uid}`** (the provider already writes their own doc;
no new client write paths):

| Field | Input | Limits |
|---|---|---|
| `publicBio` | textarea with counter | 0–500 chars, trimmed |
| `publicCity` | text | 0–60 chars |
| `publicState` | select of the 36 states + FCT (new `NIGERIAN_STATES` constant in `packages/shared`; no list exists today) | one of the list, or empty |
| `coverImage` | upload with preview and remove, wide crop hint (3:1) | image, ≤ 5 MB, compressed with the existing `compressImage` |

- Cover goes to Storage **`users/{uid}/profile-cover`** (same pattern as `profile-photo`).
- Validation with zod, like the rest of the settings forms. A **"View my public profile"** link opens
  the user app's `/providers/{uid}` (user-app origin from the existing env/config).
- Bio help text: "Shown to everyone on your public profile. Don't include phone numbers or emails;
  buyers message you in the app."

### 2. Backend: `publicProfiles/{uid}`

New Cloud Function **`syncPublicProfile`** in `functions/src/public-profile.ts`
(`onDocumentWritten("users/{userId}")`, region `us-central1`, default options):

- Builds the public doc with a **pure, exported `publicProfileFrom(user)`** that copies only a whitelist:

  | Public field | From `users/{uid}` |
  |---|---|
  | `displayName` | `businessName`, else `firstName` + `lastName`, else `fullName`/`name` |
  | `photoURL` | `photoURL` / `profileImage` |
  | `coverImage` | `coverImage` |
  | `bio` | `publicBio` (trimmed, cut to 500) |
  | `city`, `state` | `publicCity`, `publicState` (trimmed, cut to 60) |
  | `verified` | `verified === true` (admin-set; same flag as the seller badge) |
  | `memberSince` | `createdAt` |
  | `updatedAt` | server time |

  Never copied: email, phone, gender, `location`/geohash, KYC fields, referral, role internals, wallet.
- **Only providers** (`role === "provider"`) get a record. If a user stops being a provider or the
  `users` doc is deleted, the record is deleted.
- **Writes only when the public fields changed** (compare with the current record), so the many
  unrelated `users` writes (location pings, FCM tokens, settings) cost one read and no write.
- Bio cleanup on the server too: strip control characters and collapse runs of blank lines. Phone
  numbers and emails in the bio are **masked** (`[contact hidden]`), using a small helper with tests,
  because off-app contact undermines escrow.
- **Backfill:** `runIndexBackfill` gains `only: "publicProfiles"` (and runs it with no `only`), which
  pages through `users` where `role == "provider"` and writes each record. Run from the admin app
  (Treasury → "Rebuild Indexes").

### 3. Rules

- **Firestore:** `match /publicProfiles/{uid} { allow read: if true; }` and no client writes
  (Cloud Functions only).
- **`users/{uid}` update rule:** the owner may write `publicBio`, `publicCity`, `publicState`,
  `coverImage`; add size checks (`publicBio` ≤ 500, city ≤ 60, string types) so a client can't
  store a huge value.
- **Storage:** `match /users/{userId}/profile-cover { allow read: if true; allow delete: if isUser(userId); allow create, update: if isUser(userId) && isImage(5); }`

### 4. User app: profile reads the record first

- `useProviderProfile` also loads `getDoc(publicProfiles/{id})` (public; missing is fine).
- `resolveProviderIdentity` takes the record and prefers it: name, photo, bio, city/state, verified.
  Existing sources stay as fallbacks (expert profile, then listings), so providers without a record
  yet (before the backfill) look exactly as they do today.
- Header additions: the **cover image** in the banner (gradient stays as fallback), **"Member since
  <Month Year>"**, city/state as location. The About section shows the record's bio, falling back to
  the expert bio.
- No other pages change.

## Tests

- **Functions unit** (`functions/test/public-profile.test.ts`): `publicProfileFrom` copies only the
  whitelist (a user doc stuffed with email, phone, location, KYC fields produces none of them),
  display-name fallback order, limits and trimming, non-providers get null,
  contact masking (Nigerian phone formats `080…`, `+234…`, spaced/dashed; emails), unchanged input →
  no write.
- **Rules** (`functions/test/rules.test.ts`): anyone (guest included) reads `publicProfiles/X`; no
  client (owner included) writes it; the owner can set `publicBio` ≤ 500 but not 501 chars; another
  user can't.
- **Storage rules** (`functions/test/storage-rules.test.ts`): owner uploads `profile-cover` image
  ≤ 5 MB; non-image, > 5 MB, or another user is refused; anyone reads it.
- **User app**: `resolveProviderIdentity` prefers the record and falls back without it; page test
  shows the cover, "Member since" and the record's bio.
- **Provider app**: settings form validation (bio length, state list) and that save writes the
  four fields.
- Checks: `npm run build`, `npm run lint`, `npm run test:unit`, `npm run test:rules` in `functions/`;
  lint, test and build in `apps/user` and `apps/provider`.

## Deploy order

1. Rules first: `firebase deploy --only firestore:rules,storage` (the new public read and the
   owner's `users` fields; nothing reads the record yet).
2. Functions: `firebase deploy --only functions:syncPublicProfile,functions:runIndexBackfill`.
3. Run the backfill from the admin app ("Rebuild Indexes", or only `publicProfiles`).
4. Provider app (providers can now fill in bio, cover and city).
5. User app.

## Decisions for the owner

1. **Display name when there's no store name:** plan uses first + last name, the same name courses
   and events already show. Alternative: first name + last initial for privacy.
2. **Contact info in the bio:** plan masks phone numbers and emails on the server. Alternative: allow
   them.

## Not in this change

- Admin tools to hide or edit a provider's bio (moderation). Today an admin would clear `publicBio`
  on `users/{uid}` directly.
- Follow a provider, and combined reviews across products, courses and consultations.
- Moving listings to read their provider name and photo from the record (they keep their copies).
