# UI Rules — EazyBuka (User App)

Concise rules for building EazyBuka UI consistently. The system is **shadcn/ui (new-york) + Radix +
Tailwind CSS 4**, using the default **neutral** token palette with one brand accent. Prefer the
shared primitives in `src/components/ui/*` and semantic tokens over ad-hoc markup.

Grounded in the real `src/index.css`, `components.json`, and the built pages. See
[ui-tokens.md](./ui-tokens.md) for exact token values and [code-standards.md](./code-standards.md)
for styling conventions.

---

## Design tokens (semantic, not raw colors)

Colors are shadcn CSS variables defined in `src/index.css` as **oklch** and exposed to Tailwind
via `@theme inline`. Use the **semantic utility** that maps to them — never invent hex for
surfaces/text:

| Use for            | Utility                                             |
| ------------------ | --------------------------------------------------- |
| Page/app surface   | `bg-background` / `text-foreground`                 |
| Cards, popovers    | `bg-card` / `text-card-foreground`, `bg-popover`    |
| Muted/secondary    | `text-muted-foreground`, `bg-muted`                 |
| Borders / inputs   | `border-border`, `border-input`                     |
| Focus ring         | `ring-ring` (base layer already sets `outline-ring/50`) |
| Sidebar            | `bg-sidebar`, `text-sidebar-foreground`, …          |
| Destructive        | `text-destructive` / `bg-destructive`               |

- Radius scale derives from `--radius: 0.625rem` → use `rounded-sm/md/lg/xl` (shadcn maps them).
- Dark mode exists via the `.dark` class (tokens have dark values). **Don't hardcode `bg-white` /
  `text-gray-*` for structural surfaces** — it breaks dark mode. ⚠️ **Known deviation:** the
  fixed header and several pages currently hardcode white/gray; new work should use tokens.

---

## Brand accent

The one intentional non-token color is the brand mustard:

- **Accent `#FFDB58`** (mustard) — primary CTAs, active/loading accents, PWA theme color.
- **Hover** currently appears as both `#E6C34F` and `#ffd13d`, and a darker `#D4A900`
  (`YELLOW_DARK`) for gradients. ⚠️ **Standardise on one hover shade** (recommend `#E6C34F`) —
  ideally promote the accent + hover to tokens in `ui-tokens.md` and stop scattering raw hex.
- **Pale tints** for accent backgrounds/banners: `#FFF7D6` (`YELLOW_LIGHT`), `#FFFBEC`, or
  Tailwind `amber-50/100/200`.

```tsx
// Canonical primary CTA
<Button className="bg-[#FFDB58] text-gray-800 hover:bg-[#E6C34F] font-semibold">
  Book Now
</Button>
```
⚠️ CTA text color is inconsistent today (`text-gray-800` vs `text-white`). Pick one — mustard is
light, so **dark text (`text-gray-800`) reads better** and is the preferred default.

---

## Status / semantic colors

A small, consistent set (Tailwind scales are fine for these states):

| State                         | Colors                                              |
| ----------------------------- | --------------------------------------------------- |
| Success / accepted / paid     | `text-green-600`, `bg-green-50`, `border-green-200` |
| Pending / brand / in-progress | mustard accent / `amber-*`                          |
| Error / cancelled / failed    | `text-red-600`, `bg-red-50` (or `text-destructive`) |
| Info / neutral meta           | `text-muted-foreground`                             |
| Ratings                       | `fill-yellow-400 text-yellow-400` (star)            |

Map order/request statuses to these consistently (see status machines in
[architecture.md](./architecture.md)).

---

## Layout

- **App shell:** `DashboardLayout` = `SidebarProvider` (default **collapsed**, `defaultOpen={false}`)
  + `AppSidebar` + a **fixed** `DashboardHeader` (`fixed top-0`, `h-14`, `bg-white/95` blur).
  Main content sits below the header (`mt-20`) and renders through `<Outlet/>`.
- **Content width:** center wider pages with `max-w-2xl` / `max-w-5xl mx-auto` (as the booking,
  payment-summary and service-details pages do). Don't stretch forms full-bleed on desktop.
- **Responsive, mobile-first:** design for mobile, enhance up (`md:grid-cols-2`, etc.). Use the
  `useSidebar()` / `use-mobile` `isMobile` flag for mobile-only affordances (e.g. the header "⋮"
  menu). This is a PWA — assume touch and small screens first.
- `position: fixed` **is** used deliberately for the header and sticky action bars — that's fine here.

---

## Page scaffold (subpages)

Feature subpages follow a consistent top pattern:

1. `<Header leftSide={<Input .../>} EnableProfile />` — the shared `components/ui/header` with a
   search input on the left and profile affordance on the right.
2. A **Breadcrumb** (`components/ui/breadcrumb`) showing the trail, e.g.
   `Service → Book Service`, `Field Experts → Book Consultation`.
3. The page body in Cards.

Keep this order so navigation feels the same across Services, Field Experts, and Orders.

---

## Cards

Content sections live in the shadcn `Card` (`Card` / `CardContent`). Use `bg-card` (default) —
don't put color on the card surface; color goes **inside** via badges, tints, text, and borders.
Accent-framed cards use `border-amber-200`; success cards use `border-green-200 bg-green-50`.

---

## Typography

- Font: the default Tailwind sans stack (no custom web font is configured). If a brand font is
  introduced, wire it as `--font-sans` in `index.css` and document it here.
- Hierarchy (as used in pages): page/section titles `text-2xl font-bold` (or `text-xl font-bold`
  on denser screens); primary text `text-sm`/`text-base` `font-medium`; muted meta
  `text-xs text-muted-foreground` (avoid raw `text-gray-500` for new work — prefer the token).
- One weight change per element; don't stack multiple emphases.

---

## Buttons

Use the shadcn `Button` with variants:
- **Primary CTA** → mustard accent (see Brand accent). Full-width on mobile forms
  (`w-full`), taller for key actions (`py-6 text-lg` on the main booking CTA).
- **Secondary** → `variant="outline"` (accent outline where it should read as branded:
  `border-[#FFDB58] text-[#E6C34F]`).
- **Ghost/icon** → `variant="ghost" size="icon"` (header toggle, expanders).
- Success confirm → `bg-green-600 hover:bg-green-700 text-white`.

---

## Forms & inputs

- Use shared `Input`, `Textarea`, `Label`, `Select`, `RadioGroup`, `Checkbox`, `Calendar`,
  `Popover` from `components/ui/*`. The `Input` supports `leftIcon`/`rightIcon` (used for search).
- Validate with react-hook-form + zod; show inline errors and a `toast` on submit failure.
- Mark required fields with `*` in the label (as booking forms do). Disable inputs while
  `submitting` and show a spinner in the CTA.

---

## Feedback: loading, toasts, dialogs

- **Loading:** centered `Loader2` spinner, accent-colored:
  `<Loader2 className="w-8 h-8 animate-spin text-[#FFDB58]" />`. Full-screen loads center in
  `h-screen`; inline CTA loads show a small spinner + label ("Finding Providers…").
- **Toasts (sonner):** `toast.success/error/info` for all user feedback. Human messages only —
  never raw error strings.
- **Dialogs:** use shadcn `Dialog` for blocking flows (e.g. the provider-search dialog). Prevent
  dismiss while an async search is in-flight.
- **Realtime waiting states** (matching) get a friendly spinner + reassuring copy and a Cancel
  action; resolve to a success card or an empty/"none available" state.

---

## Empty & error states

Every section that can be empty needs a state:
- Short muted text (`text-muted-foreground`), optional icon above, and a CTA if there's a next
  action ("Back to Services"). The field-expert match page is the reference for waiting / no-result
  / error states.

---

## Money & data formatting

- Currency is **Naira**: `₦{amount.toLocaleString()}` (or `toLocaleString("en-NG")`). Always format;
  never print raw numbers.
- Distances: `{km.toFixed(1)} km`. Ratings: number + star. Dates/times via `date-fns` /
  `react-day-picker`.

---

## Do / Don't

**Do**
- Reuse `components/ui/*` primitives and semantic tokens.
- Keep the accent to CTAs/active states; dark text on mustard.
- Design mobile-first; test as an installed PWA.

**Don't**
- Don't hardcode structural `bg-white`/`text-gray-*` (breaks dark mode) — use tokens. *(existing
  code does; don't add more.)*
- Don't scatter new raw hex — the only sanctioned literal is the brand accent (until tokenised).
- Don't add gradients to card surfaces (banners may use subtle accent gradients).
- Don't show raw error messages — always human-readable via `toast`.
- Don't hand-copy shadcn components — add via the CLI so they match `components.json`.
