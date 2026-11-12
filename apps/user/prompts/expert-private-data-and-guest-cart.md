# Prompt: Move private expert data off the public profile, and a guest cart on the device

Requested by the owner after guest browsing ("work on these"): move the private fields off
`field-experts/{uid}`, and build the device cart for guests (step 5 of the guest-browsing plan).

## Part A — Private expert data

### Finding

`field-experts/{uid}` is the expert's public profile. Any signed-in user can read it today, and the
guest-browsing rule (not deployed yet) would open verified experts to everyone. Rules can't hide
fields, and the doc holds:

| Field | Written by | Contains | Read by |
|---|---|---|---|
| `upcomingConsultations[]` | `fulfillConsultationPayment` (consultation-payments.ts), `payWithWallet` | **client name, address, phone, amount paid**, payment reference | only the double-booking check in `initializeConsultationPayment` |
| `pendingConsultationRequests[]` | `notifyNearbyFieldExperts` | client id, name | nobody |
| `phoneNumber` | `expertApprovalUpdate` (verification-review.ts) | expert's phone | provider app (own profile) |
| `certifications[]` | `expertApprovalUpdate` | certificate names, dates, file URLs | provider app (own profile); the user app doesn't show them |
| `verificationDocId` | `expertApprovalUpdate` | internal id | provider app |
| `amountEarned` | `createUserProfileDocs` (always 0; nothing ever increments it) | — | provider "Amount Earned" card |
| `bookings`, `completedConsultations`, `upcomingExams`, `completedExams` | `createUserProfileDocs` (always empty) | — | nobody |

The provider app's consultation lists come from `users/{uid}/incomingConsultations` (owner-only), not
from these arrays.

### Changes

- **Private doc** `field-experts/{uid}/private/profile`: readable by the owner and admins, written only
  by Cloud Functions. Rule:
  `match /field-experts/{expertId}/private/{docId} { allow read: if isSignedIn() && (isOwner(expertId) || isAdmin()); }`
  (no client writes).
- **Shared helper** `functions/src/shared/expert-private.ts`: `PRIVATE_EXPERT_FIELDS`, plus
  `splitExpertPrivate(data)` → `{publicUpdate (FieldValue.delete() per private field), privateData}`.
- **Writers write to the private doc:**
  - `fulfillConsultationPayment` and `payWithWallet`: `upcomingConsultations` arrayUnion → private doc.
  - `initializeConsultationPayment`: the double-booking check reads the private doc, falling back to
    the old public field until the backfill has run.
  - `notifyNearbyFieldExperts`: stop writing `pendingConsultationRequests` (unused).
  - `expertApprovalUpdate`: `phoneNumber`, `certifications`, `verificationDocId` go to the private doc
    (and approval removes them from the public doc).
  - `createUserProfileDocs`: stop seeding `amountEarned` and the always-empty arrays.
- **Self-healing:** `onFieldExpertIndexed` (already fires on every expert write) also moves any private
  field it finds into the private doc and deletes it from the public one. This covers old deployed
  code, old provider-app builds, and anything missed.
- **Backfill:** `runIndexBackfill` gains `only: "expertPrivate"` (and runs it with no `only`). It moves
  the fields on every existing expert. Run it from the admin app (Treasury → "Rebuild Indexes").
- **Provider app:** `subscribeToFieldExpert` also listens to the private doc and merges it in, so
  `fieldExpert.phoneNumber`, `certifications` and `verificationDocId` keep working. The "Amount
  Earned" card shows the sum of the expert's completed consultation orders (`orders` where
  `providerId == uid`, `orderType == "consultation"`, settled statuses), which is real data. Today
  it always shows ₦0.
- **Rules tests:** a guest and another signed-in user can't read `field-experts/E/private/profile`;
  the owner and an admin can; no client can write it.

### Deploy order (before the guest-browsing rules)

1. Functions:
   `firebase deploy --only functions:initializeConsultationPayment,functions:verifyConsultationPayment,functions:processPaystackEvent,functions:reconcilePendingPayments,functions:payWithWallet,functions:notifyNearbyFieldExperts,functions:onVerificationReviewed,functions:createUserCollections,functions:completeEmailSignup,functions:onFieldExpertIndexed,functions:runIndexBackfill`
2. Run the backfill from the admin app ("Rebuild Indexes"), or only `expertPrivate`.
3. Rules: `firebase deploy --only firestore:rules`.
4. Provider app, then user app.

## Part B — Guest cart on the device

- **Guests can add to cart without signing in.** `CartProvider` keeps guest items in localStorage
  (`eb.guestCart`) with the same `CartItem` shape (`id` = `guest-<random>`). `addToCart`,
  `updateQuantity`, `removeFromCart`, `clearCart` and `isItemInCart` work on the local list when
  signed out, using the same duplicate and quantity rules.
- **Merge on sign-in:** when a user signs in and their Firestore cart has loaded, each guest item is
  added through the normal `addToCart` path (it increments an existing product line instead of
  duplicating it). The local cart is then cleared and the drawer opens if anything moved. The
  `cart-add` pending action from the guest-browsing work is replaced by this; `wishlist-add` stays.
- **Guest UI:** the header cart icon opens the drawer with a count badge. Checkout buttons in the
  drawer (products, courses) call `requireAuth("check out")`, and after sign-in the visitor comes back
  with the cart merged. `/cart` stays account-only; the drawer's "View full cart" also asks guests to
  sign in.
- **Sign-out** clears the guest cart, so the next guest on a shared device starts empty.
- **Services** stay off for launch; service items are never added to a guest cart.
- **Tests:** unit-test the local cart helpers (add, increment, remove, merge list), and extend
  `cart-flow.test.tsx` with "guest adds a product → badge shows 1 → sign in → item moves to Firestore".

## Checks

- `functions`: `npm run build`, `npm run lint`, `npm run test:unit`, `npm run test:rules` (needs Java).
- `apps/user` and `apps/provider`: `npm run build`, tests, and lint on changed files only (no new problems).
