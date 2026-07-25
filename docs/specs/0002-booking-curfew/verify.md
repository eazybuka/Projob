# Verify: Booking curfew (10 PM) · spec 0002 · updated 2026-07-25
_Steps derived from spec 0002 requirements. `/check verify` runs these; `/test` locks the durable ones._

## UI / manual
- [ ] Add a basket totalling ~3h, open Book Service, pick a future date → the Preferred Time helper text reads "Bookings run 6:00 AM to 10:00 PM. Latest start for these services is 19:00 …" and the field caps at 19:00 → finish-by-22:00
- [ ] With that basket, force a 21:00 start and submit → blocked toast ("Bookings must finish by 10:00 PM …"), `createServiceRequest` is not called, no navigation → finish-by-22:00
- [ ] With that basket, force a 05:30 start and submit → blocked ("Bookings open at 6:00 AM …") → 6 AM opening bound
- [ ] With that basket, submit an 18:00 start → request is created and it navigates to `/services/match-result/:id`; the request doc has `scheduledEndTime` at or before 22:00 → finish-by-22:00
- [ ] Book Service for today, pick a time earlier than now, submit → blocked ("That time has already passed …") → same-day past
- [ ] Book Consultation, type Physical, pick 22:30, pay → blocked ("Physical consultations must start by 10:00 PM.") → physical curfew
- [ ] Book Consultation, type Physical, pick 05:00, pay → blocked ("Bookings open at 6:00 AM …") → 6 AM opening bound
- [ ] Same consultation switched to Online at 22:30, pay → allowed (proceeds to Paystack) → online unrestricted

## Commands
- [ ] `npx vitest run src/lib/curfew.test.ts` → all curfew unit cases pass (boundaries inclusive, same-day past, basket too long) → finish-by / start-by
- [ ] `npx vitest run src/page/services/book-service.test.tsx` → valid booking calls `createServiceRequest`; a past-22:00 booking does not → finish-by-22:00
- [ ] `cd functions && npm run build` → tsc passes (new callable + curfew guard compile)
- [ ] In the emulator, call `createServiceRequest` with a late time → it throws the curfew error and creates no `serviceRequests` doc → server enforcement
- [ ] Attempt a direct client `addDoc` to `serviceRequests` → denied by Firestore rules → backend-only creation

## Acceptance-criteria coverage
- Service window (start ≥ 06:00, finish ≤ 22:00) … covered by the 3h basket helper/cap, the 21:00 block, the 05:30 block, the 18:00 success, the vitest suites, and the emulator throw
- Physical consultation window (06:00–22:00 start) … covered by the physical 22:30 and 05:00 blocks (UI + payment path)
- Online unaffected … covered by the online 22:30 step
- Same-day past times blocked … covered by the earlier-than-now step
- Server cannot be bypassed … covered by the emulator throw and the denied direct `addDoc`
