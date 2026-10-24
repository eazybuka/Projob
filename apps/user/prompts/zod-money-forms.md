# Prompt: Validate the user app's money forms with zod

## Goal

Only the auth screens use zod today. The forms that start a payment check a few fields by hand
(or not at all), so bad input reaches the server, fails there with a generic message, or slips
through (e.g. a phone like "abc"). Requested by the owner ("check if all the input fields are
validated by zod", then "do the zod stuff"), starting with the money forms. The server keeps
re-checking everything; this is about catching mistakes before the request, with a message
under the field.

## Approach

- Keep each form's existing `useState` fields (no react-hook-form rewrite, smaller diffs).
- A zod schema next to each form; on submit, `safeParse` replaces the hand-written checks.
  Errors go into `errors: Record<string, string>` (via `fieldErrors`) and show as a small red
  line under the field; the first message is also toasted, as now. Typing clears that field's error.
- The submit button's `disabled` uses the same schema, so the button and the checks can't disagree.
- Shared pieces in `src/lib/validation.ts` (already drafted): `nairaAmount({min,max})` (whole
  naira, min/max, same limits as the server), `personName`, `emailAddress`, `nigerianPhone`
  (080…, +23480…, spaces/dashes allowed), `optionalNigerianPhone`, `fieldErrors`.

## Changes

1. **`src/page/wallet/wallet.tsx`**, top-up: `amount: nairaAmount({ min: 100 })`. Fixes decimals
   (₦1,500.50) passing the client but being rejected by `initializeWalletTopUp`.
2. **`src/page/marketplace/marketplace-checkout.tsx`**, `handlePlaceOrder`: `fullName` (personName),
   `phone` (nigerianPhone), `street` required (5–200 chars) for `standard_delivery`, `city`/`state`
   required for delivery (max 60). Coupon box: code 1–30 chars, letters/numbers only.
3. **`src/page/event/event-checkout.tsx`**, `handleConfirmOrder`: `fullName` (personName), `email`
   (emailAddress, replacing `includes("@")`), `phone` (optionalNigerianPhone), at least one ticket.
4. **`src/page/services/book-service.tsx`**, `handleSubmitRequest`: `preferredDate`, `preferredTime`
   required, `address` 5–200, `phone` (nigerianPhone), notes ≤ 1,000. The curfew and map-location
   checks stay as they are.
5. **`src/page/field-expert/book-consultation.tsx`**, before wallet/Paystack: `date` and `time`
   required; `address` 5–200 when physical; `contactNumber` (nigerianPhone); promo code ≤ 30.

Approved 2026-10-24; the owner then widened the scope ("validate all the input fields in the
application, both the provider and the user"):

6. **Every other form** in the user and provider apps, same approach: orders and disputes
   (review, dispute, dispatch, delivery PIN, rebuttal), settings/profile, verification and
   expert details, course/exam/event/consultation creation, and message boxes (non-empty,
   length cap). Search boxes and filters are left alone: any text is a valid search.

## Checks

- `npm run build` and lint the touched files.
- Each form: submit empty → field messages appear and no request is sent; fix them → the request goes
  out as before. Top-up `1500.5` → "Use a whole naira amount". Phone `12345` → phone message.
