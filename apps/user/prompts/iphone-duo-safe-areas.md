# Fix layout on iPhone Duo (and any device with side/top safe-area insets)

## Problem

The user app breaks on the iPhone Duo. An automated sweep (Chromium, 17 signed-in routes ×
Duo folded 382/466 wide, unfolded 626×890, 890×626, 951×368) found **no horizontal overflow and
no broken grid/flex layout**, so the bug is not a plain width/breakpoint problem.

What Chromium can't emulate is iOS's **safe-area insets**. `index.html` sets
`viewport-fit=cover`, which tells iOS "draw edge to edge, I'll pad around the hardware myself".
The app only pads the *bottom* (`.pb-safe`, `.bottom-safe`) and a couple of call screens. Nothing
handles `safe-area-inset-left/right`, and the main header ignores `safe-area-inset-top`.

On the iPhone Duo, iOS 27 reserves a side column (~84pt reported) for the camera/status area.
With `viewport-fit=cover` and no left/right padding, the fixed header, sidebar rail and page
content render underneath that column. The same thing happens on any iPhone in landscape (notch
on the side) and at the top when the app is installed as a PWA (standalone, no Safari bar).

## Changes

1. **`src/index.css`**: add utilities next to the existing `.pb-safe`:
   - `.pl-safe` / `.pr-safe` / `.px-safe`: `padding-left/right: env(safe-area-inset-left/right, 0px)`
   - `.pt-safe-0`: `padding-top: env(safe-area-inset-top, 0px)` (no 0.75rem floor, for bars)
2. **`DashboardHeader` (`src/App.tsx`)**: the `fixed top-0 left-0 right-0` header gets
   `pt-safe-0 px-safe` so its row sits below the status bar and clear of side insets. The header's
   height is part of the offset, so `main`'s `mt-18 sm:mt-20` becomes
   `calc(<same value> + env(safe-area-inset-top, 0px))` (arbitrary-value class).
3. **`DashboardLayout` root**: `px-safe` on the content column so page content clears the
   side column. The sidebar (`components/ui/sidebar.tsx`, `fixed inset-y-0`) gets `pl-safe` on the
   left variant so the icon rail clears the left inset; its width var stays the same.
4. **Auth layout (sign-in/up/forgot)** and full-screen pages (`course-player`, `consultation-call`,
   `message-expert`, `service-match-result`): `px-safe` on the outer wrapper.
5. **`h-screen` → `h-dvh`** in the `App.tsx` Suspense fallback, `services.tsx:84` and
   `course-player.tsx:958`, so a full-height view fits Safari's visible area on the short unfolded
   landscape screen (368 tall) instead of the larger `100vh`.

No behaviour/data changes. Insets are 0 on devices without them, so desktop and normal phones are
unaffected.

## Verification

- `npm run build` and `npm run lint`.
- Re-run the responsive sweep (scratchpad `rtest/run.mjs`) across all 12 viewports: still 0 overflow.
- Sweep with an injected `--sim-inset` stylesheet (84px left padding forced on `:root` via the
  same utilities) to check nothing is hidden or overlapped.
- Manual: Safari on the iPhone Duo (folded + unfolded, portrait + landscape) and Xcode's iOS 27
  simulator if available; also the installed PWA.
