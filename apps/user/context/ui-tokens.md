# UI Tokens — EazyBuka (User App)

The actual design tokens in this codebase. This is the **shadcn/ui default (new-york / neutral)**
palette: colors are **oklch** CSS variables in `src/index.css`, exposed to Tailwind 4 via
`@theme inline`. Use the generated **semantic utilities** — never hardcode hex for surfaces/text.
The one sanctioned literal is the brand accent (see below).

Pairs with [ui-rules.md](./ui-rules.md). Values below are copied from `src/index.css` — if you
change a token, change it there and update this file.

---

## How tokens work here (Tailwind 4)

- No `tailwind.config.ts`. `src/index.css` does `@import "tailwindcss"` then declares tokens.
- `:root` holds the light values, `.dark` the dark overrides. `@custom-variant dark (&:is(.dark *))`
  enables the `dark:` variant.
- `@theme inline { --color-*: var(--*) }` maps each CSS var to a Tailwind color, so utilities are
  auto-generated:
  - `--color-card` → `bg-card`, `text-card-foreground`, `border-card`
  - `--color-muted-foreground` → `text-muted-foreground`, etc.

```tsx
// Correct — semantic utilities
className="bg-card text-card-foreground border-border"
// Also fine — direct var when a utility doesn't fit
style={{ color: "var(--muted-foreground)" }}
```

---

## Color tokens

Every color is `oklch`. Light = `:root`, Dark = `.dark`.

| Token (utility base)        | Light (`:root`)              | Dark (`.dark`)               |
| --------------------------- | ---------------------------- | ---------------------------- |
| `background`                | `oklch(1 0 0)`               | `oklch(0.145 0 0)`           |
| `foreground`                | `oklch(0.145 0 0)`           | `oklch(0.985 0 0)`           |
| `card`                      | `oklch(1 0 0)`               | `oklch(0.205 0 0)`           |
| `card-foreground`           | `oklch(0.145 0 0)`           | `oklch(0.985 0 0)`           |
| `popover`                   | `oklch(1 0 0)`               | `oklch(0.205 0 0)`           |
| `popover-foreground`        | `oklch(0.145 0 0)`           | `oklch(0.985 0 0)`           |
| `primary`                   | `oklch(0.205 0 0)`           | `oklch(0.922 0 0)`           |
| `primary-foreground`        | `oklch(0.985 0 0)`           | `oklch(0.205 0 0)`           |
| `secondary`                 | `oklch(0.97 0 0)`            | `oklch(0.269 0 0)`           |
| `secondary-foreground`      | `oklch(0.205 0 0)`           | `oklch(0.985 0 0)`           |
| `muted`                     | `oklch(0.97 0 0)`            | `oklch(0.269 0 0)`           |
| `muted-foreground`          | `oklch(0.556 0 0)`           | `oklch(0.708 0 0)`           |
| `accent` *(shadcn neutral)* | `oklch(0.97 0 0)`            | `oklch(0.269 0 0)`           |
| `accent-foreground`         | `oklch(0.205 0 0)`           | `oklch(0.985 0 0)`           |
| `destructive`               | `oklch(0.577 0.245 27.325)`  | `oklch(0.704 0.191 22.216)`  |
| `border`                    | `oklch(0.922 0 0)`           | `oklch(1 0 0 / 10%)`         |
| `input`                     | `oklch(0.922 0 0)`           | `oklch(1 0 0 / 15%)`         |
| `ring`                      | `oklch(0.708 0 0)`           | `oklch(0.556 0 0)`           |

> ⚠️ Note: `--accent` here is the **shadcn neutral** grey token (used by Button hover/ghost), **not**
> the EazyBuka mustard brand color. Don't confuse the two — the brand accent is a separate literal
> (next section) and is **not** currently wired into `--accent`.

### Charts & sidebar
Both sets exist (defaults). Charts: `chart-1..5` (light warm/teal/blue/gold hues; dark shifts to
saturated blue/green/gold/purple/red). Sidebar: `sidebar`, `sidebar-foreground`, `sidebar-primary`,
`sidebar-accent`, `sidebar-border`, `sidebar-ring` (near-white surface in light, `oklch(0.205 0 0)`
in dark). Use `bg-sidebar`, `text-sidebar-foreground`, etc. via the shadcn `Sidebar` primitive.

---

## Brand accent (mustard) — not yet tokenised

Applied as literal hex in components today. **Recommended:** promote these to real tokens (e.g.
`--brand`, `--brand-hover`, `--brand-tint`) in `src/index.css` and replace the literals.

| Purpose            | Value                | Notes                                        |
| ------------------ | -------------------- | -------------------------------------------- |
| Accent (base)      | `#FFDB58`            | Primary CTAs, active/loading, PWA `theme_color` |
| Accent hover       | `#E6C34F` *(use this)* | ⚠️ also seen as `#ffd13d`; standardise on one |
| Accent dark        | `#D4A900`            | `YELLOW_DARK` — gradients/emphasis            |
| Accent tint (pale) | `#FFF7D6`            | `YELLOW_LIGHT` — banners/badges               |
| Accent tint 2      | `#FFFBEC`            | very pale gradient stop                       |
| Accent (Tailwind)  | `amber-50/100/200`   | card frames / soft backgrounds                |

CTA text on mustard: **dark** (`text-gray-800`) — the accent is light. (⚠️ some CTAs use
`text-white`; standardise on dark.)

---

## Status / semantic colors (Tailwind scales)

| State                     | Text            | Surface / border                    |
| ------------------------- | --------------- | ----------------------------------- |
| Success / accepted / paid | `text-green-600`| `bg-green-50`, `border-green-200`   |
| Error / cancelled         | `text-red-600` (or `text-destructive`) | `bg-red-50`          |
| Pending / brand           | mustard / `amber-*` | `amber-50/100`                  |
| Rating star               | `text-yellow-400` | `fill-yellow-400`                 |
| Muted meta                | `text-muted-foreground` | —                           |

---

## Radius

Base `--radius: 0.625rem` (10px). Scale in `@theme inline`:

| Token         | Value                      | Utility       |
| ------------- | -------------------------- | ------------- |
| `--radius-sm` | `calc(var(--radius) - 4px)` | `rounded-sm` |
| `--radius-md` | `calc(var(--radius) - 2px)` | `rounded-md` |
| `--radius-lg` | `var(--radius)`             | `rounded-lg` |
| `--radius-xl` | `calc(var(--radius) + 4px)` | `rounded-xl` |

Buttons/inputs default to `rounded-md`; cards to `rounded-xl` (shadcn defaults). Avatars/pills use
`rounded-full`.

---

## Component sizing (from the real primitives)

**Button** (`components/ui/button.tsx`, CVA):
- Sizes: `default h-9 px-4 py-2` · `sm h-8 px-3` · `lg h-10 px-6` · `icon size-9` · `icon-sm size-8`
  · `icon-lg size-10`. Base: `rounded-md text-sm font-medium gap-2`, icons auto-sized to `size-4`.
- Variants: `default` (`bg-primary`), `secondary`, `outline`, `ghost`, `link`, `destructive`.
  **Brand CTAs override with `className="bg-[#FFDB58] …"`** since mustard isn't a variant.
- Focus ring: `focus-visible:ring-ring/50 ring-[3px]` (accessible focus — keep it).

**Header:** fixed, `h-14` (56px), `bg-white/95` blur. Main content offset `mt-20`.

Typography sizes actually used: titles `text-2xl`/`text-xl` `font-bold`; body `text-sm`/`text-base`
`font-medium`; meta `text-xs`. Prefer `text-muted-foreground` over raw greys for new work.

---

## Utilities in `index.css`

- Base layer: `* { @apply border-border outline-ring/50 }`, `body { @apply bg-background text-foreground }`.
- `tw-animate-css` imported for animation utilities (spinners use `animate-spin`).
- Custom scrollbar utilities: **`.scrollbar-hide`** (hide scrollbar) and **`.scrollbar-thin`**
  (6px thin, oklch thumb, dark-aware). Use these instead of ad-hoc scrollbar CSS.

---

## Do / Don't

**Do**
- Use semantic token utilities (`bg-card`, `text-muted-foreground`, `border-border`).
- Keep the brand accent to CTAs/active states; dark text on mustard; `#E6C34F` hover.
- Use the radius scale and shadcn `Button` sizes rather than custom heights.

**Don't**
- Don't hardcode `bg-white`/`text-gray-*` for structural surfaces — breaks dark mode; use tokens.
- Don't confuse shadcn `--accent` (neutral grey) with the mustard **brand** accent.
- Don't scatter new raw hex — the brand mustard is the only sanctioned literal (until tokenised).
- Don't change token values in components — edit `src/index.css` and update this file.
