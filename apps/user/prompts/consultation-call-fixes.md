# Implementation prompt: Consultation call UI/UX fixes

Fixes for the Stream Video consultation call (`src/page/field-expert/consultation-call.tsx`
+ `consultation-call.css`), from user-reported issues. Same-scope bug fixes only, no new
features.

## Issues → root cause → fix

### 1. Call doesn't fill the whole screen (looks "boxed", unlike the provider app)

**Cause:** the route `/field-experts/consultation-call` is nested under `DashboardLayout`
(`src/App.tsx:282-289`). That layout renders the sidebar + `DashboardHeader` and wraps the
outlet in `<main className="w-full mt-20">`. So the call's `h-[100dvh]` surface is pushed
down 5rem under the header and sits inside the dashboard chrome → the boxed look. The
provider app renders the call as a bare full-screen route.

**Fix:** pull `consultation-call` out of `DashboardLayout` into its own bare protected route
so it renders edge-to-edge. In `src/App.tsx`:

- Remove the `<Route path={'consultation-call'} .../>` line from inside the
  `/field-experts` `DashboardLayout` block.
- Add, still inside `<Route element={<ProtectedRoute />}>` but NOT inside any
  `DashboardLayout`:
  ```tsx
  <Route path={'/field-experts/consultation-call'} element={<ConsultationCall />} />
  ```
  The full path stays `/field-experts/consultation-call`, so the callers in
  `consultation details.tsx` need no change.

### 2. User and provider share the same avatar colour (both mustard) — self should differ

**Cause:** the camera-off avatar is the SDK default, tinted by
`--str-video__primary-color: #ffdb58` for everyone.

**Fix:** render a custom `VideoPlaceholder` that colours the tile by
`participant.isLocalParticipant` — **self = teal `#0EA5A4`**, remote = mustard `#FFDB58`.
Show 1–2 letter initials from the participant name. (On the provider screen the expert is
"self", so the same rule makes each person see themselves in the distinct colour.)

### 3. The same person appears more than twice

**Cause:** duplicate **Stream sessions for the same user id**. Every reload / extra tab /
React 19 StrictMode double-mount creates a fresh `sessionId` for the same `userId`; stale
"ghost" sessions linger until Stream's heartbeat drops them (~seconds). `SpeakerLayout`
renders one tile per session, so the same user shows 2–3 times. (It is exaggerated in
testing because the user + expert are the same account — same name.) In production the user
uid ≠ expert uid.

**Fix:** stop relying on `SpeakerLayout` (no dedupe) and render a small custom layout that
**dedupes participants by `userId`**, keeping the best session per user (prefer the local
session for self, then a video-publishing session, then latest `joinedAt`). This removes the
visible ghosts immediately and also lets us control full-bleed fill (issue 1 inner) and the
self colour (issue 2).

### 4. Timer not synchronized between the two apps (one is seconds/a minute behind)

**Cause:** each app runs its **own local `setInterval` countdown** starting from
`totalSeconds` at the moment *that app* joins (`consultation-call.tsx:55,67-71`). The user
and expert join at different instants, so the two countdowns are permanently offset by the
join gap.

**Fix:** anchor the countdown to the **shared** `session.started_at` (identical value for
every participant, from `useCallSession()`), and recompute from `Date.now()` each tick
(self-correcting, no accumulated drift):

```ts
const { useCallSession, useCallCallingState } = useCallStateHooks();
const session = useCallSession();
const startedAtMs = session?.started_at ? new Date(session.started_at).getTime() : null;
// remaining = totalSeconds - (now - startedAt)/1000, clamped at 0
```

Tick every 1s; when `remaining <= 0` and joined → `toast("Your booked time is up.")` +
`call.leave()` (unchanged auto-end → redirect). Because both apps subtract from the same
`started_at`, their clocks agree to within device NTP skew instead of the join gap.

> Note the provider app must make the **same** change (see cross-app notes) or the two
> timers still won't match.

### 5. Toolbar controls are too dark against the black stage

**Cause:** default `CallControls` buttons are near-black on the near-black stage.

**Fix (CSS in `consultation-call.css`):** give the control buttons a visible translucent
light fill + light icon colour + hover state, and a bit more spacing:

```css
.str-video.easybuka-call .str-video__call-controls { gap: 12px; padding: 10px 8px; }
.str-video.easybuka-call .str-video__call-controls__button {
    background: rgba(255, 255, 255, 0.14);
    color: #f9fafb;
}
.str-video.easybuka-call .str-video__call-controls__button:hover {
    background: rgba(255, 255, 255, 0.26);
}
```
(Keep the existing mustard-primary contrast rule.)

## Concrete code changes

### `src/page/field-expert/consultation-call.tsx`

Add imports: `useMemo`, and from the SDK `ParticipantView`, `useParticipantViewContext`,
plus type `VideoPlaceholderProps` and `StreamVideoParticipant`.

1. **Brand placeholder** (module-level component):
   ```tsx
   function BrandVideoPlaceholder({ style }: VideoPlaceholderProps) {
       const { participant } = useParticipantViewContext();
       const isSelf = participant.isLocalParticipant;
       const label = (participant.name || participant.userId || "?").trim();
       const initials = label.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
       return (
           <div style={style} className="easybuka-placeholder">
               <div className={`easybuka-avatar ${isSelf ? "is-self" : "is-remote"}`}>{initials}</div>
               <span className="easybuka-name">{isSelf ? "You" : label}</span>
           </div>
       );
   }
   ```

2. **Deduped, full-bleed layout** (replaces `<SpeakerLayout />`):
   ```tsx
   function CallGrid() {
       const { useParticipants } = useCallStateHooks();
       const participants = useParticipants();
       const unique = useMemo(() => {
           const byUser = new Map<string, StreamVideoParticipant>();
           const score = (p: StreamVideoParticipant) =>
               (p.isLocalParticipant ? 4 : 0) + (p.videoStream ? 2 : 0) +
               (p.joinedAt ? new Date(p.joinedAt).getTime() / 1e13 : 0);
           for (const p of participants) {
               const cur = byUser.get(p.userId);
               if (!cur || score(p) > score(cur)) byUser.set(p.userId, p);
           }
           return [...byUser.values()];
       }, [participants]);
       return (
           <div className="easybuka-grid" data-count={Math.min(unique.length, 4)}>
               {unique.map((p) => (
                   <ParticipantView key={p.sessionId} participant={p}
                       VideoPlaceholder={BrandVideoPlaceholder} className="easybuka-tile" />
               ))}
           </div>
       );
   }
   ```
   Render `<CallGrid />` inside the existing `relative flex-1 overflow-hidden` wrapper.

3. **Timer:** swap the local-decrement `remaining` state for the `session.started_at`
   anchor described in issue 4. Keep the warn-at-60s styling and auto-end/redirect logic.
   `totalSeconds` stays the booked cap.

### `src/page/field-expert/consultation-call.css`

Add the toolbar rules (issue 5), the grid, tile, placeholder, and avatar rules:

```css
.str-video.easybuka-call .easybuka-grid {
    display: grid; gap: 8px; width: 100%; height: 100%; padding: 8px;
    grid-auto-rows: 1fr;
}
.str-video.easybuka-call .easybuka-grid[data-count="1"] { grid-template-columns: 1fr; }
.str-video.easybuka-call .easybuka-grid[data-count="2"],
.str-video.easybuka-call .easybuka-grid[data-count="3"],
.str-video.easybuka-call .easybuka-grid[data-count="4"] { grid-template-columns: 1fr 1fr; }
.str-video.easybuka-call .easybuka-tile {
    width: 100%; height: 100%; border-radius: 16px; overflow: hidden; min-height: 0;
}
.str-video.easybuka-call .easybuka-placeholder {
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    gap: 12px; width: 100%; height: 100%; background: #161616;
}
.str-video.easybuka-call .easybuka-avatar {
    display: flex; align-items: center; justify-content: center;
    width: clamp(64px, 18vmin, 140px); aspect-ratio: 1; border-radius: 999px;
    font-weight: 700; font-size: clamp(20px, 6vmin, 44px); color: #1f2937;
}
.str-video.easybuka-call .easybuka-avatar.is-self   { background: #0ea5a4; color: #f9fafb; }
.str-video.easybuka-call .easybuka-avatar.is-remote { background: #ffdb58; color: #1f2937; }
.str-video.easybuka-call .easybuka-name { color: #f9fafb; font-size: 14px; font-weight: 600; }
```

## Cross-app changes the PROVIDER app needs (so these actually work end-to-end)

1. **Timer (required for sync):** the provider app must also compute its countdown from the
   shared `session.started_at` (`useCallSession()`), not a local countdown from its own join.
   If only one side changes, the two timers still disagree. Same booked cap on both sides.
2. **Self colour (optional, symmetric):** apply the same
   `participant.isLocalParticipant` → distinct-colour avatar so the expert also sees
   themselves in a different colour. (Purely cosmetic on their side.)
3. **Duplicates:** ensure the provider app calls `call.leave()` and `client.disconnectUser()`
   on unmount, and dedupes by `userId` the same way; the ghosts come from stale sessions of
   the same uid. No shared-state change needed.
4. **Unchanged contract:** both apps keep joining call type `default`, id
   `consult-{requestId}` — no change.

## Optional follow-up (not in this slice)

Server-authoritative auto-end: have `getStreamVideoToken` (or a small new callable)
`getOrCreate` the call with `settings_override.limits.max_duration_seconds = hours*3600`.
Stream then sets a shared `session.timer_ends_at` and ends the call server-side at zero, so
the countdown is perfectly synced and enforced even if a client's clock is off. Deferred
because it needs both apps to agree not to override call settings on join.

## Checks

- `npm run build` and `npm run lint` clean.
- From Orders → a consultation → Video/Call: call is edge-to-edge full screen; tiles fill;
  self avatar is teal, other is mustard; no duplicate tile for the same account after
  reload settles; countdown matches the provider app; toolbar icons clearly visible.
