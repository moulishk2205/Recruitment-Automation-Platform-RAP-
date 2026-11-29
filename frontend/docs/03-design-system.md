# 03 · Design System

Derived from the approved RAP Brand Identity sheet. All tokens live in
[`styles/globals.css`](../styles/globals.css); brand strings and the status vocabulary live in
[`lib/config/brand.ts`](../lib/config/brand.ts).

---

## 1. Token architecture

Three layers, in order. Always consume the **semantic** layer in components.

```
Raw brand palette   →   Semantic tokens   →   Tailwind utilities
--rap-teal              --primary             bg-primary
```

1. **Raw brand palette** (`--rap-*`) — the literal values from the brand sheet. Immutable. Never
   re-tinted, never referenced directly by a component.
2. **Semantic tokens** (`--primary`, `--muted-foreground`, …) — meaning, not colour. These are what
   change between light and dark.
3. **Tailwind bridge** (`@theme inline`) — exposes semantic tokens as utilities.

Using `bg-primary` instead of `bg-[#0EA5A5]` is what makes dark mode work without touching a single
component.

---

## 2. Palette

### Primary

| Token      | Hex       | Utility             | Role                          |
| ---------- | --------- | ------------------- | ----------------------------- |
| Midnight   | `#0A0F1C` | `bg-brand-midnight` | Dark-mode background, hero    |
| Royal Blue | `#0F172A` | `bg-brand-royal`    | Sidebar, primary text (light) |
| Teal Blue  | `#0EA5A5` | `bg-brand-teal`     | **Primary action colour**     |
| Emerald    | `#10B981` | `bg-brand-emerald`  | Success                       |
| Gold       | `#F5C542` | `bg-brand-gold`     | **Accent / primary CTA**      |
| Ivory      | `#F7F7F2` | `bg-brand-ivory`    | Sunken surfaces               |

### Secondary

| Token      | Hex       | Utility               | Role                                |
| ---------- | --------- | --------------------- | ----------------------------------- |
| Charcoal   | `#1A1F2E` | `bg-brand-charcoal`   | Dark-mode card surface              |
| Slate      | `#334155` | `bg-brand-slate`      | Structure                           |
| Steel      | `#475569` | `text-brand-steel`    | Muted text (light) — 4.9:1 on white |
| Light Teal | `#14B8A6` | `bg-brand-light-teal` | Primary in dark mode                |
| Amber      | `#F59E0B` | `text-brand-amber`    | Warning text                        |
| Coral      | `#EF4444` | `bg-brand-coral`      | Destructive                         |

### Gradients

| Name      | Value                      | Utility               |
| --------- | -------------------------- | --------------------- |
| Teal      | `#0EA5A5 → #0F172A`        | `.bg-gradient-teal`   |
| Gold      | `#F5C542 → #F59E0B`        | `.bg-gradient-gold`   |
| Gold text | applied as background-clip | `.text-gradient-gold` |

`.text-gradient-gold` renders the terminal **P** of the RAP wordmark.

---

## 3. Status colours

The recruitment lifecycle vocabulary (brand sheet §07). Defined once in `lib/config/brand.ts` as
`STATUS_PRESENTATION` and consumed via `<StatusBadge>`.

| Status      | Colour          | Utility                 |
| ----------- | --------------- | ----------------------- |
| New         | Blue `#3B82F6`  | `bg-status-new`         |
| In Progress | Gold `#F5C542`  | `bg-status-progress`    |
| Shortlisted | Teal `#0EA5A5`  | `bg-status-shortlisted` |
| Rejected    | Coral `#EF4444` | `bg-status-rejected`    |

`StatusBadge` always pairs the colour with a **dot and a text label**, so status is never
communicated by colour alone (WCAG 1.4.1).

### Match-score bands

`matchScoreBand(score)` in `lib/config/brand.ts`. Thresholds mirror the platform workflow rule
"match > 90% → notify recruiter".

| Score | Band      | Colour                  |
| ----- | --------- | ----------------------- |
| ≥ 90  | Excellent | `text-success`          |
| 75–89 | Strong    | `text-primary`          |
| 60–74 | Moderate  | `text-warning`          |
| < 60  | Low       | `text-muted-foreground` |

---

## 4. Semantic tokens

The full set, available as `bg-*`, `text-*`, `border-*`:

| Token                          | Light         | Dark             | Use                         |
| ------------------------------ | ------------- | ---------------- | --------------------------- |
| `background`                   | `#FFFFFF`     | Midnight         | Page                        |
| `foreground`                   | Royal         | `#E2E8F0`        | Body text                   |
| `surface`                      | `#FFFFFF`     | Charcoal         | Raised panels               |
| `surface-muted`                | `#F8FAFC`     | `#151A27`        | App background behind cards |
| `card` / `card-foreground`     | White / Royal | Charcoal / light | Cards                       |
| `primary`                      | Teal          | Light Teal       | Primary actions, links      |
| `accent`                       | Gold          | Gold             | Primary CTA fill            |
| `muted-foreground`             | Steel         | `#94A3B8`        | Secondary text              |
| `destructive`                  | Coral         | `#F87171`        | Destructive actions         |
| `success` / `warning` / `info` | —             | —                | Feedback                    |
| `border` / `input`             | `#E2E8F0`     | `#24304A`        | Hairlines, field borders    |
| `ring`                         | Teal          | Light Teal       | Focus ring                  |
| `sidebar*`                     | Royal family  | near-black       | Navigation rail             |
| `chart-1…6`                    | —             | —                | Chart series                |

**Teal is the interactive colour; gold is the emphasis colour.** Primary buttons are gold-filled;
links, active nav, focus rings, and progress fills are teal.

---

## 5. Typography

Loaded via `next/font/google` in `src/app/layout.tsx`, exposed as CSS variables on `<html>`.

| Role     | Family      | Weights         |
| -------- | ----------- | --------------- |
| Headings | **Poppins** | 400/500/600/700 |
| Body, UI | **Inter**   | variable        |

### Scale

| Element  | Size                             | Weight | Notes   |
| -------- | -------------------------------- | ------ | ------- |
| H1       | 36px                             | 700    | Poppins |
| H2       | 28px                             | 600    | Poppins |
| H3       | 22px                             | 500    | Poppins |
| Label    | 16px                             | 500    | Inter   |
| **Body** | **16px mobile → 14px from `md`** | 400    | Inter   |
| Caption  | 12px                             | 400    | Inter   |

> **Deliberate deviation.** The brand sheet specifies 14px body. We start at **16px** and step down
> to 14px at the `md` breakpoint. 16px is the accessibility floor for body text and prevents iOS
> from zooming the viewport when an input receives focus. Desktop density is unchanged.

> **Implementation note.** `styles/globals.css` sets `font-family` from `var(--font-inter)` /
> `var(--font-poppins)` directly, **not** via Tailwind's `--font-sans`. Tailwind v4's
> `@theme inline` tokens are inlined into utilities and are not reliably readable as custom
> properties from plain CSS, so `var(--font-sans)` silently resolved to the system stack. Do not
> "simplify" this back.

---

## 6. Theming

`next-themes` with `attribute="class"`, `defaultTheme="light"`, `enableSystem`. Dark mode is a
`.dark` class on `<html>`; the custom variant is declared as
`@custom-variant dark (&:where(.dark, .dark *))`.

Users switch theme from the topbar toggle or **Settings → Preferences**. Light is the default
because the brand dashboard reference is light-first.

When adding a component, verify both themes. Common failures: transparent glass surfaces that
vanish in light mode, and borders that disappear in dark.

---

## 7. Spacing, radius, elevation

- **Radius** — `--radius: 0.625rem` with `sm`/`md`/`lg`/`xl` derived. Cards use `rounded-xl`,
  controls `rounded-md`, pills `rounded-full`.
- **Elevation** — `shadow-sm` on cards and raised buttons. Depth comes from borders and surface
  tone, not heavy shadows.
- **Page container** — `max-w-[1600px]`, padding `p-4` mobile / `p-6` desktop.
- **Breakpoints** — Tailwind defaults: `sm` 640 · `md` 768 · `lg` 1024 · `xl` 1280.
  `lg` is the meaningful one: sidebar becomes a rail, tables reveal secondary columns.

---

## 8. Motion

- Micro-interactions **150–300ms**, `transition-colors` preferred.
- Animate `transform`/`opacity`, never `width`/`height`.
- Hover states change colour or background, **never scale** — scaling shifts layout in dense tables.
- `prefers-reduced-motion: reduce` is honoured globally in `styles/globals.css`; you do not need to
  handle it per component.

---

## 9. Accessibility rules

Non-negotiable:

- **Contrast** ≥ 4.5:1 for body text. `--muted-foreground` is Steel (4.9:1) in light mode for this
  reason — do not lighten it.
- **Focus** — every interactive element shows a visible ring. `:focus-visible` is styled globally;
  never remove an outline without replacing it.
- **Touch targets** ≥ 44×44px effective on touch devices.
- **Icon-only buttons** require `aria-label`.
- **Never colour alone** — pair with text, icon, or shape.
- **Inputs** are 16px on mobile to prevent iOS zoom.
- A **skip link** to `#main-content` is in the root layout; keep the `id` on the main region.

---

## 10. Adding a component

1. Semantic tokens only — no raw hex, no `bg-[#...]`.
2. Compose with `cn()` from `@/lib/utils/cn` and expose `className` for overrides.
3. Use `cva` for multi-variant primitives (see `components/ui/button.tsx`).
4. `lucide-react` icons at a consistent size; `aria-hidden="true"` when decorative.
5. Verify light **and** dark, and 375 / 768 / 1024 / 1440 widths.

---

**Next:** [04 · Component Reference](04-components.md)
