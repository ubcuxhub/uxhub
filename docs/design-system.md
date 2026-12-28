# Portal design system

Condensed index of the Figma file
[1.0 Portal Design System – UBC UX Hub](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/1.0-Portal-Design-System-UBC-UX-Hub)
(v1.0, last updated Oct 27, 2026; snapshot taken 2026-10-30). Figma stays the
source of truth for the existing library; the student event-card badge decision
in §3.3 is an extension awaiting Figma sync. Page links open the page's main
frame. Section 6, "How to use in Claude Design", is left out.

## Contents

| # | Page | |
| --- | --- | --- |
| 1.1 | [How to read this file](#11-how-to-read-this-file) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-4959) |
| 2.1 | [Colour](#21-colour) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-5077) |
| 2.2 | [Typography](#22-typography) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-5364) |
| 2.3 | [Layout grid](#23-layout-grid) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-5548) |
| 2.4 | [Spacing and density](#24-spacing-and-density) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-5681) |
| 2.5 | [Radius and stroke](#25-radius-and-stroke) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-5766) |
| 2.6 | [Elevation](#26-elevation) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-5837) |
| 2.7 | [Iconography](#27-iconography) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-5874) |
| 2.8 | [Motion](#28-motion) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-6271) |
| 2.9 | [Writing and terminology](#29-writing-and-terminology) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-6331) |
| 2.10 | [Accessibility](#210-accessibility) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-6548) |
| 2.11 | [Figma variables](#211-figma-variables) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-6724) |
| 2.12 | [Dark mode](#212-dark-mode) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-7664) |
| 3.1–3.17 | [Components](#3-components) | see table |
| 4.1–4.5 | [Patterns](#4-patterns) | see table |
| 5.1–5.2 | [Branding](#5-branding) | see table |
| 0 | [Library page](#library-page-0) | [Figma](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=0-1) |

---

## 1.1 How to read this file

- The file documents everything the portal is built from and is the source of
  the Figma library. Work through Foundations first.
- Every page has the same layout: header (location left, section number
  right), title (the name as in Figma and code), one- or two-sentence intro,
  examples (variants, states, sizes), then grey rule cards.
- Conventions:
  - Green frames are Do, red frames are Don't.
  - `[BRACKETED TEXT]` is content still to come. Never ship it.
  - Sample names, numbers and dates are made up.
  - `lowercase-hyphenated` names are tokens (Figma and CSS variables share
    them; Tailwind classes differ, see §2.11). `CapitalizedNames` are
    components (same in Figma and React).
  - 3.10–3.16 are drawings of components not yet in the library.
- House rules: Canadian English; Title Case for navigation and page titles,
  sentence case everywhere else; white pages; content starts 40px from the
  top, level with the X logo; buttons, fields, badges and tags are pills;
  Lucide icons at 1.5px.

## 2. Foundations

### 2.1 Colour

Calm neutral surfaces, one blue for action. Screens use semantic tokens only;
primitives exist for aliases and brand moments.

| Token | Light | Use |
| --- | --- | --- |
| `background-default` | #FFFFFF (neutral-0) | Page |
| `background-secondary` | #F8F8FA (neutral-100) | Secondary areas, list rows |
| `background-surface-card` | #FFFFFF | Cards, panels, dialogs |
| `background-surface-subtle` | #F1F2F5 (neutral-200) | Skeletons, placeholders, selected nav |
| `background-surface-hover` | #FCFCFC (neutral-50) | Hover on rows and nav |
| `text-primary` | #111111 | 18.9:1 on white |
| `text-secondary` / `text-muted` | #5F6368 | 6.0:1 on white / 5.4:1 on subtle |
| `text-disabled` | #5C6A7C | 4.6:1 on disabled fill |
| `text-inverse` | #FFFFFF | On primary |
| `border-default` | #D9DCE3 | Edges |
| `border-subtle` | #E8EAF0 | Dividers |
| `action-primary` | #325DC4 (blue-500) | The only filled action |
| `action-primary-hover` / `-strong` | #2A4DA0 / #192F63 | Hover / pressed |
| `action-secondary` | #FFFFFF | With `border-default` |
| `action-focus` | #5F81D1 (blue-300) | 3.8:1 focus ring |
| `action-destructive` | #F62D2D (red-500) | 3.9:1, bold or large labels only |
| `action-destructive-hover` / `-strong` | #D11D1D / #AC0000 | Hover / pressed |
| `action-disabled-background` / `-border` | #E8EAF0 / #D9DCE3 | Disabled |

Status (always text on its own background, always with a word):

| Tone | Text on background | Contrast | Example |
| --- | --- | --- | --- |
| Success | #166534 on #DFFCE9 | 6.5:1 | Going. Active marks #00A33E |
| Warning | #92400E on #FEF3C7 | 6.4:1 | Waitlisted |
| Error | #B42318 on #FEE4E2 | 5.5:1 | Full; also field errors |
| Info | #1D4ED8 on #DBEAFE | 5.5:1 | Accepted; also action banner tint |

- **Brand gradient:** blue-500 → purple-500, top to bottom. Sign-in panel,
  membership card, marketing. Never on an event.
- **Event colours:** organizers set a header colour and an event colour,
  from presets (Blue #325DC4, Orchid #C983C7, Slate #4A5E8A) or any colour.
  Header colour is a flat fill when there's no header image. Event colour fills
  the ticket (45% white tint at top → event colour at bottom) and the featured
  Home card (135°, event colour → tint). Keep text off event colours, except
  the ticket: white or `text-primary`, whichever contrasts more.
- Dialogs sit on `overlay-scrim` rgba(17, 17, 17, 0.4).

### 2.2 Typography

One family, **DM Sans**, weights 400/500/600, 13 text styles; every line
height on the 4px grid.

| Token | Class | Size / line | Weight | Use |
| --- | --- | --- | --- | --- |
| `header-1` | `text-h1` | 32 / 40 | 600 | Sign-in heading, member home greeting |
| `header-2` | `text-h2` | 24 / 32 | 600 | Page titles, timeline months |
| `header-3` | `text-h3` | 20 / 28 | 600 | Page sections, dialog titles |
| `subheading` | `text-subheading` | 18 / 26 | 500 | Card and panel titles |
| `body` | `text-body` | 16 / 24 | 400 | Copy, inputs, sidebar items |
| `body-medium` | `text-body-medium` | 16 / 24 | 500 | Form labels, emphasis |
| `body-small` | `text-small` | 14 / 20 | 400 | Metadata, helper text |
| `table-text` | `text-table` | 14 / 20 | 400 | Table cells |
| `table-heading` | `text-table-heading` | 16 / 24 | 500 | Column headings |
| `button` | `text-button` | 16 / 24 | 500 | Button labels |
| `button-small` | `text-button-small` | 14 / 20 | 500 | Small buttons |
| `label` | `text-label` | 13 / 18 | 500 | Chips, tags, counts, sidebar group labels |
| `status-label` | `text-badge` | 12 / 16 | 500 | Status badges |

The token names are the Figma style names; code uses the class column (keys in
`src/app/globals.css`). Figma's extra weight styles have no class of their own:
add a weight, e.g. `text-small font-medium`, `text-body font-semibold`.

No all caps or letter-spacing anywhere. Marketing only: `display-xl` 56/64 and
`display-lg` 40/48, never in the portal.

### 2.3 Layout grid

| Style | Width | Frame | Columns | Margin | Gutter | Top spacing | Chrome |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Desktop | ≥1024 | 1440 | 12, stretch | 64 | 32 | 40, level with the logo | 256px sidebar |
| Tablet | 600–1023 | 768 | 8, stretch | 24 | 32 | 40 | 88px collapsed sidebar |
| Mobile | ≤599 | 390 | 4, stretch | 20 | 16 | 32 below the app bar | 56px app bar, menu in a drawer |

- The first thing in the content area (action banner, back pill or title)
  starts 40px from the top. Page actions like Publish sit in the title row,
  never above it. No header bar fills the space. Sidebar-less screens (Sign in)
  centre content.
- Side peek drawer top bars (and a record's full page, which uses the same
  bar) start at 40px too from `sm` up; on phones the bar is compact (12px).
  Dialogs centre but stay ≥40px from the top; taller ones scroll inside.
- Content blocks span whole columns. Tables scroll sideways inside their card
  on small screens.

### 2.4 Spacing and density

4px scale: `space-1` 4, `-2` 8, `-3` 12, `-4` 16, `-5` 20, `-6` 24, `-8` 32,
`-10` 40, `-12` 48, `-16` 64. Code uses Tailwind's spacing scale, which has
the same values (`space/4` → `gap-4`, `p-4`); there are no `--space-*`
variables.

| Density | Where | `size-control` | `size-table-row` | `size-nav-row` |
| --- | --- | --- | --- | --- |
| Comfortable | Member screens | 40 | 56 | 44 |
| Compact | Admin tables | 32 | 40 | 44 |

Set via the Density collection in Figma, `data-density` in code. Touch targets
stay ≥44px on mobile.

### 2.5 Radius and stroke

Everything clickable or typeable is a pill; containers soften as they grow.

| Token | px | Use |
| --- | --- | --- |
| `radius-none` | 0 | Images flush to a card top |
| `radius-xs` | 2 | Tiny marks |
| `radius-sm` | 4 | Checkboxes |
| `radius-md` | 6 | Nav rows, menu items |
| `radius-lg` | 8 | Event cards, list rows |
| `radius-xl` | 12 | Cards, panels, banners, toasts |
| `radius-2xl` | 16 | Dialogs, sign-in card, tables, popovers |
| `radius-3xl` | 24 | Event thumbnails, large media |
| `radius-4xl` | 32 | Hero media |
| `radius-full` | 999 | Buttons, inputs, chips, tabs, avatars, badges, tags |

Code uses Tailwind's default `rounded-*` classes, which have the same values
(`radius-xl` → `rounded-xl`); there are no `--radius-*` variables.

Stroke: `thin` 1px (default borders, `border`), `medium` 1.5px (emphasized
outlines, all icons, `border-[1.5px]`), `thick` 2px (focus rings, selected
states, `border-2`; focus rings use the `focus-ring` utility).

### 2.6 Elevation

Borders separate surfaces, not shadows.

| Level | Surface | Treatment |
| --- | --- | --- |
| 0 | Page | `background-default`, no border or shadow |
| 1 | Card | `border-default` only; hover changes border/fill, never lifts |
| 2 | Menus, tooltips, toasts | Border + `shadow-overlay` |
| 3 | Dialog | Border + `shadow-overlay` + `overlay-scrim` |

`shadow-overlay`: `0 1px 2px rgba(17,17,17,.04), 0 4px 16px rgba(17,17,17,.06)`.
Never stronger, no coloured shadows, glows or neon focus.

### 2.7 Iconography

Lucide (`lucide-static` 1.55.0; `lucide-react` in code), 1.5px stroke.

- **Sizes:** two, and nothing between. **20px (`size-5`) for app chrome:** the
  sidebar nav (12px gap) and its trigger, the side peek drawer and record page
  top bar (close, expand, collapse), empty-state icons, large placeholder or
  illustrative icons (ImageUpload, the EventCard no-image calendar), the
  builder's section navigator status marks, and the ConfirmDialog title icon
  and SettingsDialog list chevron on phones. **16px (`size-4`) for everything
  else:** beside text of any size (8px gap, centred), in buttons of every size
  (including `sm` and `icon-sm`), badges, menus, fields, inline status icons,
  stat cards, the calendar caption, Ticket. There is no 14px or 24px icon.
  Icon-only buttons are 28–32px circles with a `border-subtle` edge, an
  accessible label and a tooltip; their icon is 16px, 20px only in the chrome
  above.
- **Exception:** a glyph inside a small mark scales with the mark: the switch
  thumb check, avatar fallback icons, toast status dots, and the remove × in a
  searchable-dropdown chip or a colour-picker swatch. Non-icon `size-*` uses
  (decorative circles, thumbs, spinners, boxes) are not icons.
- **In code:** a container sets the default (`[&_svg:not([class*='size-'])]:size-4`
  in Button and Badge, the shadcn pattern), so an icon's own `size-*` class
  always wins. A plain `[&_svg]:size-*` on a container would out-specify it.
- **Colour:** `text-secondary` by default; status colour inside badges.
- Decorative icons have no hover/pointer and are hidden from screen readers.
- No emoji. No brand icons: use the company's own logo file (e.g. LinkedIn).

| Area | Mapping |
| --- | --- |
| Navigation | `house` Home · `calendar` Events · `layout-dashboard` Dashboard · `calendar-check` Manage Events · `users` Manage Users · `list` Change Log · `user` Profile · `log-out` Log Out · `panel-left-close`/`-open` sidebar · `arrow-left` back pill |
| Event details | `calendar` date · `clock` time · `map-pin` venue · `link` links · `globe` website · `mail` email · `ticket` ticket · `qr-code` ticket code · `image` placeholder · `upload` upload |
| Status badges | `hourglass` Pending/Waitlisted · `circle-alert` Accepted · `circle-check` Going · `user-check` Checked in · `lock` Full · `circle-minus` Not selected |
| Actions | `search` · `plus` · `pencil` · `trash-2` · `ellipsis` · `x` · `check` · `chevron-down/left/right` · `list-filter` · `download` · `external-link` · `eye`/`eye-off` |
| Feedback | `circle-check` success · `circle-alert` error · `triangle-alert` warning · `info` info |

### 2.8 Motion

The Portal Motion handoff in Notion is the spec: every motion spot by page,
with a demo, priority and reduced-motion behaviour. Tokens live in
`src/styles/tokens/motion.css`. Use a token class (`duration-base
ease-out`) or variable (`var(--duration-base)`), never a typed millisecond
value, unless the spot's row approves a one-off.

| Duration | CSS variable / class | Value | Tier | Use |
| --- | --- | --- | --- | --- |
| `duration/instant` | `--duration-instant` / `duration-instant` | 0ms | Functional | Movement under reduced motion; old content leaving before new fades in |
| `duration/fast` | `--duration-fast` / `duration-fast` | 150ms | Functional | Hover, press, focus, colour changes; menus, dialogs, tooltips and toasts leaving |
| `duration/base` | `--duration-base` / `duration-base` | 200ms | Functional | Menus, popovers, dialogs, content swaps entering; thumbs and highlights moving; drawers and sheets leaving |
| `duration/slow` | `--duration-slow` / `duration-slow` | 250ms | Functional | Toasts entering; drawers, sheets and the sidebar entering |
| `duration/expressive` | `--duration-expressive` / `duration-expressive` | 600ms | Expressive | Ticket flip, success moments |
| `duration/loop` | `--duration-loop` / `duration-loop` | 1200ms | Functional | One spinner turn; one QR scan-line pass |

| Easing | CSS variable / class | Curve | Tier | Use |
| --- | --- | --- | --- | --- |
| `ease/out` | `--ease-out` / `ease-out` | `cubic-bezier(0, 0, 0.2, 1)` | Functional | Entering, hover, press, colour changes |
| `ease/in` | `--ease-in` / `ease-in` | `cubic-bezier(0.4, 0, 1, 1)` | Functional | Leaving |
| `ease/in-out` | `--ease-in-out` / `ease-in-out` | `cubic-bezier(0.4, 0, 0.2, 1)` | Functional | Moving between two spots |
| `ease/expressive` | `--ease-expressive` / `ease-expressive` | `cubic-bezier(0.16, 1, 0.3, 1)` | Expressive | Ticket spin, membership card, checkmark draw-on |
| `ease/linear` | `--ease-linear` / `ease-linear` | `linear` | Functional | Spinners and timers only |

A bare `transition` is `fast` on `ease-out`.

- **Tiers:** functional motion stays at or under 250ms and is the only tier
  in payments, applications, errors, account info, destructive actions and
  admin. Expressive motion (at most 1000ms) is for decorative moments only:
  the ticket, membership, the Log in brand panel.
- **Direction:** `ease-out` entering, `ease-in` leaving, `ease-in-out`
  moving between two spots. No bounce.
- **Properties:** animate only `opacity`, `transform`, `background-color`,
  `border-color` and `color`. Never animate width or height; space is
  reserved, so content never shifts after load.
- **Reduced motion:** movement drops to a fade or an instant change, and
  expressive motion shows its still frame. Spinners keep turning.
- Cards never lift. Buttons show progress in place. Content loads into shaped
  skeletons, which stay still (no pulse). Hubbo doesn't animate.

**Ambient brand motion.** The one place motion is decoration rather than
feedback: the auth shell's brand panel (`BrandMotion`, used on sign-in,
sign-up, password reset and setup).

- **Decorative only:** `aria-hidden`, no pointer events, never carries
  information or blocks a control.
- **Once:** the shape tiles fall and settle a single time when the shell
  mounts (about 2s, staggered) on the ease-out curve, with no overshoot or
  bounce, and never loop or replay while the member moves between auth
  screens. After that, only a slow sway of a few pixels and about a degree
  (ease-in-out, 9–14s cycles, since it never starts or stops).
- **Cursor glow** only for a fine, hovering pointer (`(hover: hover) and
  (pointer: fine)`); nothing on touch.
- **Cheap:** `transform` and `opacity` only; paused while the tab is hidden.
- **Reduced motion** shows the finished still frame: settled tiles, no sway,
  no glow.
- **Never behind text the member is reading:** it lives in the brand panel
  only; below `lg` the panel becomes a static header with no motion.

### 2.9 Writing and terminology

**Voice:** clear not corporate; ambitious not intimidating; playful not
chaotic. Strictly functional for payments, applications, errors, registration,
account info, destructive actions and admin. Personality only in low-risk
moments (empty states, welcomes).

- Canadian English. "UBC UX Hub" first, then "UX Hub" (never "UXHub"/"UX HUB").
  Always UXathon, Figma, FigJam. No emoji.
- Title Case: page titles, main sections, sidebar nav, named features. Sentence
  case: buttons, headings, card titles, labels, helper text, messages, table
  headings, badges. Never all caps.
- No full stops on buttons, nav, labels, badges, short headings. Serial comma;
  "and" not "&". Rare exclamation marks, never in functional messages.
  Ellipsis only for in-progress actions ("Saving…"). En dashes for ranges only;
  no em dashes in headings, hero lines or buttons.
- Dates `August 19, 2026` / `Aug 19`; times `7:00 PM`, `7:00–8:30 PM`,
  `Jan 9–10`; add "PT" for non-local audiences; numerals for anything scanned.

| Term | Use |
| --- | --- |
| Portal | The product. "Go to portal" |
| Dashboard | Admin overview page only, never the whole portal |
| Member / User | Member in member-facing copy; User only in admin/system contexts |
| Applicant / Attendee / Registrant | Application review / event and check-in / admin only (status always "Going") |
| Membership | Explorer, Innovator, Faculty, Non-UBC. Never "tier" or "plan" |
| Application | Never "registration" while a decision is pending |
| Registration | A reserved or confirmed spot |
| Purchase | When payment is involved; never "register" while payment is needed |
| Check-in / check in | Noun-adjective / verb |

Nav labels never change: Home, Events (members); Dashboard, Manage Events,
Manage Users, Change Log (admins).

Interface copy: buttons are a 1–3 word verb, same verb everywhere (not
"Continue/Submit/Yes"). Visible labels; placeholders give examples; mark the
few optional fields "Optional". Filters are nouns matching table headings. One
word per status. Empty states say what's missing and what happens next.
Success confirms without celebration. Errors say what went wrong and how to fix
it, without codes. Confirmation dialogs: the action is the title
("Delete event?"), the body states the consequence. Links name the
destination, never "Click here".

### 2.10 Accessibility

WCAG 2.2 AA.

| Area | Target |
| --- | --- |
| Text contrast | 4.5:1; 3:1 at ≥24px or ≥19px bold |
| Non-text contrast | 3:1 for control borders, focus rings, icons, chart marks |
| Focus | Visible 2px `action-focus` ring, never removed |
| Target size | ≥24×24; 44px for primary touch targets |
| Keyboard | Everything works without a mouse (Tab, Enter/Space, arrows, Esc returns focus to trigger) |
| Status | Never colour alone: word + icon where space allows |
| Motion | No essential info in animation |
| Content | Labels name the action, alt text, states say what to do next |

Known gaps from the contrast table: white on `action-destructive` (3.9:1) is
large/bold text only; `border-default` on white is 1.4:1, below 3:1 for input
outlines.

Before shipping: labels and accessible names, icon-button tooltips, sensible
focus order, statuses readable in greyscale, alt text, errors beside fields,
works at 200% zoom and phone width.

### 2.11 Figma variables

Figma names map directly to CSS variable names: replace the slash with a
hyphen and add `--` (`action/primary` ↔ `--action-primary`). Tailwind
classes use one shadcn-style vocabulary and follow the table below.

| Collection | Modes | Contents |
| --- | --- | --- |
| Colour Primitives | Value | 49 raw colours in Figma (`--colour-<hue>-<step>`): neutral, blue, purple, green, yellow, red, dark. Hide from publishing |
| Colour Tokens | Light, Dark | 36 semantic tokens, each aliasing a primitive; `overlay/scrim` is raw |
| Radius Tokens | Value | `radius/none` … `radius/full` |
| Stroke Tokens | Value | `thickness/thin`, `medium`, `thick` (classes `border`, `border-[1.5px]`, `border-2`) |
| Spacing Tokens | Value | `space/1` … `space/16` |
| Density | Comfortable, Compact | `size/control`, `size/table-row`, `size/nav-row` |
| Icon colour | 10 modes | `icon/colour` → text and status tokens per mode |

Text styles map to the classes in the 2.2 table (`Headers/Header 1` →
`text-h1`, `Body/Small Body` → `text-small`, `Badge/Labels/Status Label` →
`text-badge`). Effect style `Shadow/Overlay` → `--shadow-overlay`. Radius,
Spacing and Stroke map to Tailwind's default classes (2.4, 2.5); only the
Density variables exist in CSS, used as `h-(--size-control)`. Motion
variables `duration/*` and `ease/*` map to `--duration-*` and `--ease-*` and
their classes (2.8).

Rules: bind every fill, stroke, radius, gap and padding to a variable (a raw
hex or typed number is a bug); screens use Colour Tokens only.

#### Colour code syntax

Use a shadcn slot with its conventional meaning wherever one exists. For the
remaining tokens, `X` is a fill, `X-foreground` is text on that fill,
`X-hover` / `X-active` are its states, and `X-border` is its edge. Set each
Figma colour variable's **Code syntax → Web** to the value in the last
column.

`destructive` intentionally uses Tailwind's per-property namespaces:
`bg-destructive` is the action red, while `text-destructive` and
`border-destructive` use the readable error red. Error feedback therefore uses
`bg-error text-destructive`; there is no `error-foreground` class.

| Figma variable | CSS variable | Class(es) | Code syntax (Web) |
| --- | --- | --- | --- |
| `background/default` | `--background-default` | `bg-background` | `bg-background` |
| `background/secondary` | `--background-secondary` | `bg-section` (sidebar: `bg-sidebar`) | `bg-section` |
| `background/surface-subtle` | `--background-surface-subtle` | `bg-muted`; `bg-secondary` for shadcn secondary buttons and badges | `bg-muted` |
| `background/surface-default` | `--background-surface-default` | `bg-background` | `bg-background` |
| `background/surface-card` | `--background-surface-card` | `bg-card` | `bg-card` |
| `background/surface-modal` | `--background-surface-modal` | `bg-popover` | `bg-popover` |
| `background/surface-hover` | `--background-surface-hover` | `bg-accent` | `bg-accent` |
| `text/primary` | `--text-primary` | `text-foreground` (and the surface `*-foreground` classes) | `text-foreground` |
| `text/secondary` | `--text-secondary` | `text-muted-foreground` | `text-muted-foreground` |
| `text/muted` | `--text-muted` | `text-muted-foreground` | `text-muted-foreground` |
| `text/disabled` | `--text-disabled` | `text-disabled-foreground` | `text-disabled-foreground` |
| `text/inverse` | `--text-inverse` | `text-primary-foreground`, `text-destructive-foreground` | `text-primary-foreground` |
| `border/default` | `--border-default` | `border-border`, `border-input` | `border-border` |
| `border/subtle` | `--border-subtle` | `border-border-subtle`, `divide-border-subtle` | `border-border-subtle` |
| `action/primary` | `--action-primary` | `bg-primary`, `text-primary`, `border-primary`, `ring-primary` | `bg-primary` |
| `action/primary-hover` | `--action-primary-hover` | `hover:bg-primary-hover` | `bg-primary-hover` |
| `action/primary-strong` | `--action-primary-strong` | `active:bg-primary-active` | `bg-primary-active` |
| `action/secondary` | `--action-secondary` | `bg-background` with `border-border` | `bg-background` |
| `action/focus` | `--action-focus` | `ring-ring`, `outline-ring`, `focus-ring` | `outline-ring` |
| `action/disabled-border` | `--action-disabled-border` | `border-disabled-border` | `border-disabled-border` |
| `action/disabled-background` | `--action-disabled-background` | `bg-disabled` | `bg-disabled` |
| `action/destructive` | `--action-destructive` | `bg-destructive`, `ring-destructive` | `bg-destructive` |
| `action/destructive-hover` | `--action-destructive-hover` | `hover:bg-destructive-hover` | `bg-destructive-hover` |
| `action/destructive-strong` | `--action-destructive-strong` | `active:bg-destructive-active` | `bg-destructive-active` |
| `status/success-text` | `--status-success-text` | `text-success-foreground` | `text-success-foreground` |
| `status/success-background` | `--status-success-background` | `bg-success` | `bg-success` |
| `status/success-active` | `--status-success-active` | `bg-success-solid` | `bg-success-solid` |
| `status/warning-text` | `--status-warning-text` | `text-warning-foreground` | `text-warning-foreground` |
| `status/warning-background` | `--status-warning-background` | `bg-warning` | `bg-warning` |
| `status/error-text` | `--status-error-text` | `text-destructive`, `border-destructive` | `text-destructive` |
| `status/error-background` | `--status-error-background` | `bg-error` | `bg-error` |
| `status/info-text` | `--status-info-text` | `text-info-foreground` | `text-info-foreground` |
| `status/info-background` | `--status-info-background` | `bg-info` | `bg-info` |
| `transaction/positive` | `--transaction-positive` | `text-transaction-positive` | `text-transaction-positive` |
| `transaction/negative` | `--transaction-negative` | `text-transaction-negative` | `text-transaction-negative` |
| `overlay/scrim` | `--overlay-scrim` | `bg-scrim` | `bg-scrim` |

The shadcn `chart-*` and `sidebar-*` slots and the code-only `brand-*`
utilities remain namespaced as written. The pre-migration utilities (`fg-*`,
`action*`, `surface-*`, `*-bg`, `status-*`, `text-text-*`, `background-*`,
`overlay-scrim`) were removed; lint rejects them and names the replacement
from this table.

### 2.12 Dark mode

Every colour token has Light and Dark values; set `data-theme="dark"` in code
or switch the Colour Tokens mode in Figma.

| Token | Light | Dark |
| --- | --- | --- |
| `background-default` / `surface-card` | #FFFFFF | #111111 |
| `background-secondary` / `surface-modal` | #F8F8FA / #FFFFFF | #1B1C20 |
| `background-surface-subtle` | #F1F2F5 | #25272C |
| `background-surface-hover` | #FCFCFC | #17181B |
| `text-primary` | #111111 | #F4F5F7 |
| `text-secondary` / `muted` | #5F6368 | #A8AEB8 |
| `text-disabled` | #5C6A7C | #9AA1AC |
| `border-default` | #D9DCE3 | #666C78 |
| `border-subtle` | #E8EAF0 | #30333A |
| `action-primary` | #325DC4 | #325DC4 |
| `action-primary-hover` | #2A4DA0 | #3F68D0 |
| `action-primary-strong` | #192F63 | #2A4DA0 |
| `action-focus` | #5F81D1 | #89A4E4 |
| `status-success-text` / `-background` | #166534 / #DFFCE9 | #6EE7A0 / #0F2E1C |
| `status-warning-text` / `-background` | #92400E / #FEF3C7 | #FCD34D / #2E2410 |
| `status-error-text` / `-background` | #B42318 / #FEE4E2 | #FCA5A5 / #3A1414 |
| `status-info-text` / `-background` | #1D4ED8 / #DBEAFE | #93B4F5 / #172554 |
| `transaction-positive` | #00A33E | #6EE7A0 |
| `transaction-negative` | #B42318 | #FCA5A5 |
| `overlay-scrim` | rgba(17,17,17,.4) | rgba(0,0,0,.6) |

Cards stay the page colour with a border; rows, menus and modals step up a
shade; hover lightens instead of darkening. Brand gradient, event colours,
Hubbo and the white logo don't change. Contrast on the dark page: primary
17.3:1, secondary 8.5:1, status text >7:1, edges 3.6:1.

## 3. Components

| # | Page | Components | Figma |
| --- | --- | --- | --- |
| 3.1 | Buttons | `Button`, `IconButton`, `Spinner` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-8108) |
| 3.2 | Form controls | `TextInput`, `Select`, `SegmentedToggle`, `Checkbox`, `Switch` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-8202) |
| 3.3 | Status badges and filter chips | `StatusBadge`, `FilterChip` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-8338) |
| 3.4 | Navigation | `Sidebar`, `SidebarItem`, `Tabs`, `Tab`, `Pagination` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-8672) |
| 3.5 | Cards | `Card`, `EventCard`, `StatCard` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-8849) |
| 3.6 | Table | `Table`, `Table/Cell` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-8926) |
| 3.7 | Overlays | `DropdownMenu`, `Tooltip`, `Dialog` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-9111) |
| 3.8 | Feedback | `Toast`, `ActionBanner`, `EmptyState` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-9202) |
| 3.9 | Avatars and event timeline | `Avatar`, `AvatarGroup`, `EventTimeline` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=112-4) |
| 3.10 | Colour picker | `ColourSwatch`, `ColourPicker` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-9396) |
| 3.11 | Date and time fields | `DateTimeField`, `DatePicker`, `TimePicker` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-9530) |
| 3.12 | Textarea, radio, image upload | `Textarea`, `Radio`, `ImageUpload` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-9789) |
| 3.13 | Searchable dropdown | `SearchableDropdown` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-9952) |
| 3.14 | Section navigator | `SectionNavigator` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-10073) |
| 3.15 | Side peek drawer | `SidePeekDrawer`, `DetailRow`, `TransactionRow`, `Tag`, `GhostIconButton` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-10231) |
| 3.16 | Table toolbar and selection | `TableToolbar`, `SearchField`, `SortFilterPanel` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-10724) |
| 3.17 | Slider | `Slider` | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=160-5) |

### 3.1 Buttons

- Variants: **Primary** (`action-primary` fill, white label; one per view),
  **Secondary** (white, `border-default`; everything else), **Dotted**
  (`variant="dotted"`, secondary styling with a dotted border for optional add/link actions), **Destructive**
  (only inside a confirming Dialog).
- Sizes: md 40px (forms, pages), sm 32px (cards, tables, toolbars). States:
  Default, Hover, Pressed, Focus, Disabled, Loading (keeps width, progress in
  place). Optional 16px leading/trailing icon, 8px gap.
- Label names the result ("View ticket"); never bare "Get started",
  "Learn more" or "Submit". Hover/press change fill to `-hover`/`-strong` in
  150ms; no lift, glow or scale.

### 3.2 Form controls

- **TextInput:** pill, 44px tall, label in `body-medium` above. States Default,
  Filled, Focus, Error, Disabled; optional leading icon and label action
  ("Forgot password?").
- **Select:** one choice from five or more. For two to four, SegmentedToggle or
  radio cards.
- **SegmentedToggle:** 2–3 options; switches a view, never submits. `size="lg"`
  (34px options, 16px labels, 4px padding, no track border) is the page-level view switch,
  such as the events timeline's Upcoming | Past.
- **Checkbox:** saved with the form; supports Indeterminate and a description.
- **Switch:** takes effect immediately; thumb shows a check when on.
- Labels always visible (placeholder is a hint; passwords have none). Errors in
  `status-error-text` under the field after blur or submit, explaining the fix.
  2px `action-focus` ring.

### 3.3 Status badges and filter chips

Badges report state (not clickable); chips filter a list and toggle.

| Badge | Tone | Means |
| --- | --- | --- |
| Registration open | success | Taking registrations or applications |
| Going | success | Confirmed spot |
| Checked in | success | Ticket scanned at the door |
| Accepted | info | Accepted; member still confirms |
| Pending | warning | Applied, decision not released |
| Waitlisted | warning | On the waitlist |
| Full | error | No spots left |
| Not selected | neutral | Not accepted this time |
| Past | neutral | Event has ended |

Every badge has a 16px icon and a label; one badge per item (current status
only). Sizes Default and Large. FilterChips (optional count, Selected, Disabled)
combine, sit above the list in one row with any Select.

**Student event-card badge decision (to sync to Figma):** Use the exact labels
from [event-states.md](event-states.md), with the existing status tones and a
16px Lucide icon. Dates in badge labels use the short Pacific form shown below;
the date is part of the label, not a separate badge. This is a display mapping,
not a new stored event or application status. It supersedes `Pending` and
`Accepted` as *student event-card* labels; the nine-badge table above remains a
record of the current Figma library.

| Source | Student badge label | Tone | Lucide icon |
| --- | --- | --- | --- |
| Availability | Opens Oct 12 | info | `calendar-days` |
| Availability | Registration open | success | `door-open` |
| Availability | Full | error | `lock` |
| Availability | Registration closed | neutral | `door-closed` |
| Availability | Past | neutral | `history` |
| Own application | Under review | warning | `hourglass` |
| Own application | Waitlisted | warning | `hourglass` |
| Own application | Register by Oct 20 | info | `circle-alert` |
| Own application | Offer expired | neutral | `clock-alert` |
| Own application | Not selected | neutral | `circle-minus` |
| Own ticket | Going | success | `circle-check` |
| Own ticket | Checked in | success | `user-check` |

`Opens` and `Register by` use the event's actual date; `Oct 12` and `Oct 20`
are examples. Info marks an upcoming opening or a live confirmation deadline;
neutral marks a closed or lapsed state. Keep the existing warning, success,
and error meanings for the other rows.

### 3.4 Navigation

- **Sidebar:** 256px, 88px collapsed. Members see the Browse group (Home,
  Events); admins also see Admin (Dashboard, Manage Events, Manage Users,
  Change Log). Profile, Log Out, Collapse Sidebar at the bottom. Selected item:
  `background-surface-subtle` at `radius-md`, no underline, bar or bold-only.
  20px icon in `text-secondary`, 12px gap. Group labels use `label`, sentence
  case.
- **Phone shell header:** `AppShellHeader` provides sticky menu access below
  the sidebar's mobile breakpoint (768px, or 640px on event-builder routes). Its `SidebarInset` uses `group/shell`; pages with a
  `data-hides-app-header` top bar hide the shell header to avoid duplicate
  navigation. The app-sidebar gallery shows browsing and record-page examples.
- **Tabs:** sections of one object (Overview, Registrations 128, Teams 32,
  Judges); counts in `text-secondary`.
- **Pagination:** inside the Table's Card, "Showing 1–10 of 48 · Page 1 of 5".

### 3.5 Cards

- **Card:** white, `border-default`, `radius-xl`, never lifts or shadows. Title
  in `subheading`, description `body-small`, actions top right, footer actions
  bottom.
- **EventCard:** title, venue, date line(s), one StatusBadge, square thumbnail;
  the whole card is one link.
- **StatCard:** Value (with change), Rate (always with its count, "78% · 412 of
  528 registrants"), Not enough data (instead of 0), Loading. Change is neutral
  (arrow + words), never green up / red down.

### 3.6 Table

Admin lists. Filters above; Table and Pagination share one Card.
`table-heading` headers, `table-text` cells; empty cells show an en dash read
as "None". Loading: skeleton rows, never a spinner. Empty: plain-words message
(EmptyState when the whole page is empty).

### 3.7 Overlays

Border + `shadow-overlay`, enter in 200ms.

- **DropdownMenu:** every admin action on an object; destructive items last,
  after a divider, and open a Dialog. Optional shortcut (⌘E).
- **Tooltip:** names icon-only buttons; after 300ms on hover/focus; never
  essential info.
- **Dialog:** confirms destructive or blocking steps. Title asks the question
  ("Delete UXathon?"), buttons name both outcomes ("Keep event" / "Delete
  event"). Esc closes.
  `DialogContent showCloseButton={false}` omits the X when visible actions already
  provide dismissal; focus trapping, Escape and outside-click behavior remain.
  `closeDisabled` still blocks every dismissal while a mutation is pending.
- Keyboard: Enter opens, arrows move, Esc closes and returns focus. One overlay
  at a time. Outlines survive high-contrast mode.

### 3.8 Feedback

- **Alert:** inline note with optional icon/title/description. Variants are
  `neutral`, `warning` (default), `info` and `destructive`. Use `neutral` for
  locked settings/status summaries: `bg-muted text-foreground`, with secondary
  description text supplied by the caller. Status colours and the default
  warning treatment for existing consumers remain unchanged.

- **Toast:** bottom right, stacked, 380px, auto-dismiss after 5s. Tones Success,
  Neutral, Info, Warning, Error; optional action ("Try again"). Every admin result gets one.
  Text only, no Hubbo.
- **ActionBanner:** top of Home or an event page, one at a time; button names
  the step ("Confirm spot").
- **EmptyState:** say what goes here and offer the next step; no error colours,
  no blame. Hubbo may appear at card size (never on payments or rejections).

### 3.9 Avatars and event timeline

- **Avatar:** sizes 24/28/32/40/56/64; photo or up to two initials; always
  round; name is the accessible label.
- **AvatarGroup:** up to four faces then "+N", paired with words
  ("Team Pixel · 6 members").
- **EventTimeline:** month in `header-2`, date marker on a vertical rail, then
  an EventCard. "Jan 9", ranges "Jan 9–10", "9:00 AM–7:00 PM".

### 3.10 Colour picker

Sets an event's header and event colours in the event builder.

`ColourPicker hideLabel` retains its accessible group name while hiding the
visible label when the surrounding section already supplies a heading. Its
default label and keyboard behavior are unchanged.

- Swatch: 44px circle, 1px rgba(17,17,17,.12) edge. Selected: 2px white gap +
  2px `text-primary` ring, `aria-pressed`. Custom colours join after the
  presets with a 22px remove button. Dashed "Add" circle opens the custom
  popover (colour wheel + Hex field, "Use a 6-digit hex, like #325DC4.").
- Presets in order: Blue #325DC4 (default), Orchid #C983C7, Slate #4A5E8A.
  Removing the selected custom colour reverts to Blue.
- Swatches and hue slider are focusable; the hex field is the keyboard way to
  set an exact colour.

### 3.11 Date and time fields

- Type or pick. On blur, input is tidied to "Sat, Nov 14, 2026" and "9:00 AM".
  A time without AM/PM reads as PM; an end time takes the first match after the
  start. The event builder opts into `ambiguousStart="daytime"`: bare 7–11
  means AM and 12–6 means PM. Explicit AM/PM and 24-hour input remain supported;
  existing consumers keep the default PM interpretation.
- Date popover: selected day `action-primary` fill; today a `border-default`
  ring; out-of-range days `text-disabled`. Error: "Use a real date, like Nov 14."
- Time list: 15-minute steps; end-time options show duration ("2 hr 15 min");
  "Pacific Time" footer. Error: "End time is before the start time."
- One row per event day; "Add another date" for multi-day.
- 40px pill like TextInput; popovers `radius-2xl`, `border-default`,
  `shadow-overlay`. Enter accepts, Esc closes, focus returns.

`DateTimeFieldPair` composes existing date/time controls, preserving their labels
and date-then-time tab order. It stacks below 24rem (384px) of its own available
width and uses a flexible date plus an 8rem time column above that threshold.
`timeWidth="wide"` reserves 9rem for time, shortening the flexible date by 1rem;
registration window controls use this option. Other consumers retain the default.
Use it inside cards and sidebar layouts instead of viewport-based paired grids.

### 3.12 Textarea, radio buttons and image upload

- **Textarea:** TextInput styling with `radius-2xl`; counter ("84/280") only
  when there's a limit.
- **Radio:** 2–5 options compared at a glance (else Select or searchable
  dropdown). Selected = `action-primary` ring and dot. One group per question,
  question as legend.
- **ImageUpload:** states Empty ("Upload image · Or drag one here. JPG or PNG,
  1600 × 400 px or larger"), Dragging, Uploading (progress %, Cancel upload),
  Uploaded (Replace), Error ("That file is a GIF. Upload a JPG or PNG.").
- `ImageUpload presentation="icon"` uses a 220px tile capped to the available
  width; `presentation="header"` uses a shallow picker with “Upload header
  image” and a visually hidden, associated file label. Both keep the 4 MB limit and existing validation, progress and replace
  behavior. Omitting the prop preserves existing presentation.
- Nothing auto-submits; the page's Save or Publish does.

### 3.13 Searchable dropdown

For long searched lists (members, venues, sponsors); short fixed lists use
Select. States: Closed (placeholder names what's searched), Typing (matching
letters bold, highlighted row on `surface-subtle`, "3 matches · ↑↓ to move,
Enter to choose"), No results ("No members match "xyz"" + another way to find
it), Chosen (clear button), Multiple (removable chips; Backspace removes the
last). ARIA combobox/listbox/option; result count announced. 40px pill field;
menu `radius-2xl`, rows `radius-lg`.

### 3.14 Section navigator

Floating pill for long forms like the event builder ("04/09 · Registration ·
1 issue"); its ring fills with progress. Opens a menu above listing every
section with a state mark: Complete, Needs attention (with count), Not started
(required), Optional. Progress counts required sections only. Choosing a row
scrolls there and closes. Enter/Space opens, arrows move, Esc returns focus.

### 3.15 Side peek drawer

- Shows one record beside its list (e.g. Manage Users). Opens from the right
  over the page at 560px; the row stays highlighted; the table stays
  scrollable; another row swaps the content. Doesn't dim the page (use a Dialog
  when a decision is required).
- The drawer is the record's URL: the list is the route's layout, so a refresh
  shows the list with the drawer open. Close (chevron, Esc, browser Back)
  returns to the list.
- Top bar at 40px (12px on phones) with 20px icons (§2.7): double-chevron
  close first (tooltip names action and shortcut); the record's actions on the
  right (Edit user, Edit event).
- Users open only in the drawer: no full page, no expand. An event's expand
  button beside close ("Open as full page") opens its manager (the Overview
  tab), a full page that wears the same top bar on every tab in place of a
  back pill: close returns to the list (tooltip names it), collapse ("Collapse
  to drawer") to the list with the event's drawer open. Below `sm` the drawer
  fills the screen and the page shows close only, and on phones the manager
  hides the app header, as the drawer covers it. "Edit event" opens the
  builder, a plain page whose header starts with a "Back to event" pill to the
  manager's Overview; its unsaved-changes guard asks before that link, as
  before any other.
- Expand and collapse are one panel resizing: the drawer grows leftward into
  the manager's page, or the page shrinks back into the drawer, the two
  cross-fading inside it, while the list fades out or in behind (200ms
  ease-out, §2.8). It is a React `<ViewTransition>` pair (`RecordFrame` ↔
  `RecordPage`, list in `RecordList`), switched on only by those links'
  transition types: opening from a row still slides in, close slides out,
  swapping records doesn't animate, and close from the manager is instant.
  No morph on phones, with reduced motion, or without View Transitions
  support; the page swaps instantly there.
- Viewing: label/value text rows, not disabled inputs. Editing: fields with a
  pinned Cancel / Save changes footer; closing with unsaved changes asks first.
- Profile header: name in 24/32 with verified icon and pronouns. Interests are
  read-only outlined Tags (not FilterChips).
- TransactionRow: charges/refunds "−$15.00" in `transaction-negative`; credits
  "+$100.00" in `status-success-text` (because `transaction-positive` is 3.3:1
  on white); tabular numbers.
- Focus moves to the name on open, back to the row on close. No Hubbo.

### 3.16 Table toolbar and selection

- Default: SearchField fills the width; "Sort and filter" on the right, then
  "Export CSV" (`ExportCsvButton`) on tables that export. No Select button:
  bulk-action tables always show a checkbox column.
- Searching filters as you type; clear button once there's text.
- Rows selected: Sort and filter is replaced by "2 selected", bulk actions
  and Clear selection. Header checkbox selects the current
  results.
- Checkbox selects (own 44px hit area); clicking elsewhere on the row opens the
  drawer.
- Export CSV is a secondary button with a download icon, always visible beside
  Sort and filter; icon only on phones. It follows the view: every row the
  search and filters leave, on all pages, in the order shown. The tooltip says
  how many ("Export 38 of 142 users"). Disabled when nothing matches and while
  a download is pending. A list without Sort and filter (check-in's Attendees)
  has it beside the search field. Exporting only the selected rows is later
  work.
- Wide tables scroll sideways inside the card with a fade; first column stays
  put from 768px up (narrower, every column scrolls, so none hides under a
  pinned one); long values ellipsize.
- SortFilterPanel: popover; filters apply as picked; button shows the count
  ("Sort and filter · 2"); footer "Clear all · 12 users".

### 3.17 Slider

Pick a value by dragging, e.g. photo zoom in the crop dialog (100–300%, 10%
steps, opens at 100%). Track 6px `radius-full` `border-default`; fill
`action-primary`; 20px white thumb with 2px `action-primary` edge; focus ring
2px `action-focus` 4px out; disabled on `action-disabled-background`. Value
always shown right ("140%", `body-small`, `text-secondary`, 44px wide). Native
range input (arrows ±1 step, Page Up/Down ±10, Home/End); 44px touch hit area;
live preview while dragging.

## 4. Patterns

| # | Page | Figma |
| --- | --- | --- |
| 4.1 | Lists: judges, mentors and sponsors | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-11019) |
| 4.2 | Sponsor logos | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-11132) |
| 4.3 | Status lifecycle | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-11707) |
| 4.4a | Template: Home | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-11971) |
| 4.4b | Template: Events | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-12079) |
| 4.4c | Template: Event detail | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-12285) |
| 4.4d | Template: Sign in | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-12588) |
| 4.4e | Template: Event builder | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-12634) |
| 4.4f | Template states | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-12995) |
| 4.5 | Back navigation | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-12881) |
| 4.6a/b | Starters: Member page, Admin page (on the Patterns cover page) | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=87-1768) |

### 4.1 Lists: judges, mentors and sponsors

Event overview sections (organizer-named, e.g. Judges, Mentors, Sponsors), each
a card with heading, count ("Displaying 3 judges"), divider, then rows. Row:
`background-secondary`, 1px `border-subtle`, 8px radius, 16px padding, 20px
apart. Lead is a 64px Avatar (people) or logo on a 64px white tile
(organizations). Name 18px medium; role · company or one-line description in
`body-small` `text-secondary`. Optional right-aligned link (LinkedIn,
Portfolio, Website) labelled with the person ("Alex Chen on LinkedIn"). One
column on every screen. No sponsor tiers.

### 4.2 Sponsor logos

Grid of equal tiles linking to sponsor sites: 112px tall, `border-subtle`,
`radius-xl`, logo inside a centred 120×48 box. 5 across desktop, 3 tablet,
2 mobile. Balance by optical size; no sizing by importance, no recolouring,
always on white tiles. Use the sponsor's SVG or large transparent PNG as
supplied. Tile label is the sponsor name; logo alt is empty. Never the UX Hub
logo or Hubbo in the grid.

### 4.3 Status lifecycle

- The current Figma library lists event badges (Registration open, Full, Past)
  and member badges (Pending, Accepted, Waitlisted, Not selected, Going,
  Checked in). Student event cards use the labels in §3.3 and the priority
  rules in [event-states.md](event-states.md).
- Flows: open RSVP → Going directly. Application → Pending → Accepted (confirm
  by deadline) → Going → Checked in; or Waitlisted (spot opens → Accepted) or
  Not selected. Checked in stays Checked in after the event ends; it does not
  turn into Past. Innovators applying to UXathon are accepted on submit and
  confirm without paying. Missed confirmation deadline: Offer expired on the
  student event card, pending Figma sync.
- Only an accepted offer gets an action banner (the only status with a
  deadline). Its student event-card badge reads Register by [DATE]. Badges stay
  short.

| Status | Banner / card copy | Button | Email |
| --- | --- | --- | --- |
| Registration open | Price, capacity, sign-up deadline | Register for event · Submit application | — |
| Pending | "Application submitted. We'll email you when decisions are out." | View application | [APPLICATION RECEIVED] |
| Accepted | Banner: "You're accepted to Design Sprint. Confirm your spot by [DATE]." Greyed ticket + confirm-by date | Confirm spot | [YOU'RE ACCEPTED] |
| Waitlisted | "You're on the waitlist. If a spot opens, we'll let you know right away." | — | [YOU'RE ON THE WAITLIST] |
| Not selected | "You weren't selected this time. Keep an eye out for future events." | View events | [APPLICATION UPDATE] |
| Going | "You're going to Design Sprint. Read the participant package before the event." Ticket with QR | View ticket | [REGISTRATION CONFIRMED] |
| Checked in | Ticket marked used; team and links stay available | — | — |
| Full | "This event is full. We'd love to see you at the next one." | — | — |
| Past | "This event has wrapped up. Revisit the highlights in the photo album." | Open photo album | [EVENT RECAP] |

### 4.4 Templates

- **Home (4.4a):** "Hello, John" + "Here's what's coming up at UX Hub."; join
  banner for non-members ("Become a member"); "What's happening" featured event
  card; membership card (name, type, perk line, "Show this card at the door.
  You still register for each event.", valid-until date); Applications card
  (e.g. hiring, apply-by date).
- **Events (4.4b):** Accepted action banner on top; "9 upcoming events";
  search; Upcoming/Past toggle; EventTimeline grouped by month with a badge per
  event.
- **Event detail (4.4c):** back pill; title + status badge; dates, times,
  venue + address; Event details (website link, description); Registration card
  (participant package, ticket with "View ticket"); Your team (0/4 members,
  empty state with Hubbo, Join a team / Create team); Agenda with week tabs and
  timed rows; Judges and Sponsors lists.
- **Sign in (4.4d):** centred card: "Sign in to the UBC UX Hub Portal.",
  Continue with Google, "or continue with email", email, password (+ Forgot
  password?), "Don't have an account? Sign up".
- **Event builder (4.4e):** back to Manage Events; title + Draft badge + "Saved
  2 minutes ago"; Preview / Save draft / Publish in the title row; numbered
  sections (01/09 Basics: name, thumbnail 600×600+, page header image or
  colour, event colour, live previews of header, featured card and ticket;
  02/09 Description…) with the SectionNavigator.
- **States (4.4f):** sidebar and page title stay put. Loading: shaped
  `surface-subtle` skeletons, no spinners, `aria-busy`. Empty: say what goes
  here + next step; Hubbo resting or curious at card size. Errors: what happened
  and what to do, keep loaded content; Hubbo thinking. A failed action on a
  loaded page keeps the page and shows a toast. Examples: "No upcoming events",
  "Nothing on right now", "No events match "portfolo"" (Clear search),
  "Couldn't load events" (Try again), "This event isn't available" (Back to
  Events), "Couldn't confirm your spot" (toast).
- **Starters (4.6a/b):** Member page: title row with secondary + primary
  actions; cards stacked 24px apart spanning whole columns (half width = 6
  columns). Admin page: StatCards, one filter row above the table, Table and
  Pagination in one Card.

**Checkout composites.** `CheckoutLayout` owns the summary, busy screen and
`FlowDialog` close protection; `CheckoutPaymentSection` owns framed/unframed
payment content. For `kind="event_ticket"` with zero cents, both render a
cardless **Confirm spot** path: no Square setup, card fields or payment-security
claims. Membership and positive-price event checkout keep tokenization and buyer
verification. Prices are quotes; the database checks the amount and eligibility
before fulfillment. A changed quote asks the member to refresh. Timeouts retain
an attempt key; confirmation navigates to the existing receipt and real ticket.
Examples: `/dev/components/checkout`.

### 4.5 Back navigation

Pill link at the top of every detail page: 40px tall, fully rounded, 20px side
padding, 1px `border-default` on white; 16px left arrow, 8px gap, label in
`body` `text-primary`. Hover fill `surface-subtle`; focus 2px `action-focus`
ring 2px out. A real `<a href>` to the parent, never `history.back()`. First
item on the page, 24px from neighbours, below any action banner. Always name
the parent ("Back to Manage Events"); never bare "Back", a plain text link, or
right-aligned.

## 5. Branding

| # | Page | Figma |
| --- | --- | --- |
| 5.1 | Logo | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-13151) |
| 5.2 | Mascot (Hubbo) [WIP] | [link](https://www.figma.com/design/1JFllaWKGIMb3hBOl5m2Py/?node-id=110-13298) |

### 5.1 Logo

- Lockups: Horizontal (default), Two-line, Stacked (sign-in card), Mark
  (sidebar 36px / 32px collapsed, favicons, avatars).
- Colours: Black #161616 (portal on light), White #FAFAFA (dark surfaces,
  gradient, photos), Gradient #3A5FC4 → #B67FC6 (marketing only, never the
  portal).
- Clear space ≥ ¼ of the mark's width. Minimums: horizontal 120px, stacked
  48px, mark 24px.
- Don't stretch, recolour or redraw; no black logo on dark.

### 5.2 Mascot: Hubbo [WIP]

- **Who:** friendly face of UX Hub; they/their; welcomes, encourages,
  celebrates; warm, upbeat, fearless, curious. Illustrator and master-file link
  still `[TBD]`.
- **Emotions** (only eyes and arms change): Welcoming (first sign-in,
  onboarding), Curious (browsing, exploring empty states, tips), Excited
  (announcements, applications open), Proud (spot confirmed, membership active,
  checked in), Thinking (help, hints, can't load / not found), Resting (quiet
  empty states, waitlisted or full). Head-only set below 64px.
- **Anatomy:** one X-shaped head/body; palette Hubbo purple #C289F5, outline
  #682D9D, overalls #305DC3 / shade #1D4093 / navy outline #0A2158, buttons
  #FEB916, cheeks #F589EE, eyes #000000. Styles: full colour, one colour, head
  only. Redraws must pass the silhouette test.
- **Body rules:** can change eyes, arms, even scale, style, and outfit (themed
  campaigns only). Never bend/stretch the X, always smile and cheeks, upright on
  a ground line.
- **Motion** (same ease-out): Wave 800ms, Look around 600ms, Cheer 700ms,
  Blink 150ms every 4–6s, Settle 300ms; each plays once, ≤1s total; reduced
  motion shows the still pose; never moves while someone reads or types.
- **Usage:** one per screen. Hero 200–320px, card/empty state 96–160px,
  smallest full body 64px, head only 24–48px (print ≥25mm / 10mm). Backgrounds:
  #FFFFFF, #F4F4F4, #F4EAFE, #111111. Kept apart from the X mark except the
  portal sidebar; never stands in for it.
- **Voice:** short, warm, never pushy; "I" only in their own speech bubble; at
  most one exclamation mark; no emoji, no guilt ("Don't miss out"). Hubbo adds
  one line on top of UX Hub copy, never replaces headings, buttons or statuses.
- **Where:** show on welcomes, inviting empty states, form tips, confirmations,
  announcements, errors / no results / not available, waitlisted or full,
  admin empty states, merch. Never on payments, checkout, receipts, refunds,
  private info (profiles, settings, Manage Users drawer) or rejections
  (Not selected).
- **By surface:** sign-up complete hero 240px; Home empty card 120px; form tips
  inline 32px; social at least a third of frame height.
- **Before you ship:** 10 checks covering master artwork, matching emotion,
  only eyes/arms changed, unchanged palette, upright and uncropped, one per
  screen, calm background, no X mark nearby, not on payment/rejection/private
  screens, copy short and warm.

## Library page (0)

The published components, grouped into frames: Icons (59 `Icon/<name>`
components: 57 Lucide icons plus `linkedin` and `google` marks), Actions, Form controls,
Badges/chips/tabs (incl. `BackPill`), Cards, Overlays and feedback, Navigation
and data, People and timeline, Pickers, Textarea/radio/upload, Search and
section navigation, Drawer and table toolbar (incl. `ListRow` with Person or
Organization lead), and Patterns parts (`Ticket`, `Hubbo/Placeholder`,
`Hubbo/Full body`, `Hubbo/Head`).

## Inconsistencies in the Figma file

- 2.11 says the Colour Tokens Dark mode is "[NOT READY]" and unused, and 2.12
  says to rename it; the file already has Light and Dark modes with values
  matching 2.12.
- 2.1 lists `text-muted` as 5.4:1 "on subtle" with the same hex as
  `text-secondary`.
- `text/secondary` and `text/muted` are duplicate aliases in both modes, as
  are `background/default` and `background/surface-default`.
- Figma has 49 colour primitives and code has 48: the extra one is
  `neutral/500`, which Radio, ColourSwatch, ImageUpload and SectionNavigator
  bind directly instead of a token. The 2.11 page's own primitive table lists
  only 32.
- 1.1 says 3.10–3.16 are drawings not yet in the library, but the Library page
  already has components for all of them.
- 4.3 still marks the missed-confirmation outcome as TBD in Figma; §3.3 now
  resolves its student badge as Offer expired and needs syncing to Figma.
- Open placeholders: email templates (4.3), illustrator name and master-file
  link (5.2). The Hubbo emotion artwork is drawn; 5.2 still marks it [WIP].
- Every variable's **Code syntax → Web** shows `var(--…)` instead of the class
  in the 2.11 table, and Radius, Spacing and Stroke point at `--radius-*`,
  `--space-*` and `--stroke-thickness-*`, which code doesn't define.
- Text style descriptions name `.header-1`-style classes that don't exist; the
  classes are in the 2.2 table.
- Hover fills use `background/surface-hover` (1.02:1 on white, invisible) or
  `background/secondary`. Code uses `surface-subtle` (`bg-muted`) for hover and
  `border-subtle` for pressed (`src/components/ui/button.tsx`).
- StatusBadge lacks the five student labels code ships (§3.3). IconButton is
  drawn at 40px (code and its own description: 32px), Button lacks Ghost, and
  the Link label is black (code: `text-info-foreground`).
- **Figma follow-ups for the two-size icon scale (§2.7):** badge icons 14 to
  16; small and icon-sm button icons 14 to 16; sidebar nav icons 16 to 20; the
  side peek drawer and record page top bar icons 20; the 24px and 18px icons
  (ConfirmDialog title on phones, image upload and event-card placeholders,
  section navigator marks) redrawn at 16 or 20.


### Partial section navigation

`SectionNavigator` accepts an optional `number` on each section to retain the
original section number while later feature sections are absent. The pill,
accessible name and menu agree; the displayed total is the greatest section
number or the rendered section count. Required progress counts rendered required
sections only. Existing callers without explicit numbers keep sequential labels.
`numberFormat="plain"` displays builder numbers as `7/10` and `7` in the menu;
the default `"padded"` preserves `07/10` and `07` for existing consumers.


`Table variant="separated"` uses rounded cell ends, 12px vertical gaps, and
16px horizontal / 12px vertical cell padding for editable item summaries,
matching event sponsor item 4619:1025. Cell height follows content plus padding. It preserves native table semantics, density, selection,
keyboard actions and the internal horizontal scroller. The default joined rows
remain unchanged. See `/dev/components/table` for separated rows.

`RegistrationTicket` composes the registered-attendee card from Figma 4619:149:
a divided Registration / 1 ticket header and slots for title, description,
Ticket and actions. At a card width of 56rem, the copy column grows to 480px,
followed by a 40px gap and a 444px ticket; surplus space stays at the right.
Narrower containers order text, ticket, then vertically stacked actions, each
up to 444px wide. Actions retain natural widths in the wide layout. Features own
ticket state, QR dialogs and authorized resource links; omit a package action
when there is no accessible configured resource. See
`/dev/components/registration-ticket` for wide, phone, half-width and checked-in
examples. Existing Ticket colours, contrast, QR and used-state behavior remain.

### 3.18 Sortable section

`SortableSection` composes Card and controlled disclosure with an always-visible
drag grip, plain position number and entry count. Reordering uses the drag
handle; no separate Move up/down buttons are shown. Focus a handle and press
Up/Down to reorder with the keyboard; boundaries do not move. Disclosure and movement
are separate controls. Keep stable item keys/focus across movement, announce new
positions in the caller, and supply labelled drag/drop data. Set `dragType` to
ignore unrelated drags. The whole card accepts drops: its upper/lower half
selects before/after, with a horizontal insertion bar. The `onDrop` placement
argument describes the insertion boundary; callers adjust for removal of the
source item. `sectionId` enables programmatic focus and scrolling on creation. `ReorderControls`
provides the same drag handle and keyboard movement for entries. Collapsed content
retains edits; callers expand and focus errors before navigation. Disable lone-item handles and keep at least 44px handle targets on phones.
See `/dev/components/sortable-section` for interactive collapse/reorder examples.

Entry photos/logos reuse ImageUpload with `requirements={{ square: false }}`:
JPG/PNG up to 20 MB, with no crop and no minimum dimensions; the picker shrinks
anything over the 4 MB upload limit in the browser. Icons crop to a square and
headers to 4:1 (`requirements.aspect`) in a crop dialog first. The authorized
entry upload validates file bytes server-side; it does not enable SVG uploads.


`FieldValidation` supplies already-visible `{ target, message }` issues to fields.
Use `Field validationKey="target"` to render icon/copy errors and associate them
with its controls through the existing Field context. The caller owns delayed
required-field validation and immediate consistency feedback; fields without a
key retain existing behavior. See `/dev/components/field` for an example.


SectionNavigator defaults to sidebar-aware centered placement. Use
`placement="bottom-right"` for a fixed corner tracker (16px phone / 32px desktop
insets) that stays anchored when the sidebar expands or collapses.

The section navigation menu is non-modal: opening it preserves page scrolling
and scrollbar space, keeping the fixed trigger stationary. Escape and selection
retain the existing focus behavior.

### Location editor

`shared/LocationEditor` composes the standard segmented toggle and labelled
fields for in-person, online and hybrid locations. `LocationDraft` lives in
`src/lib/location.ts`. Callers pass a unique `prefix`, controlled `value`,
`onChange` and `restricted` (adds the public summary). Changing type preserves
inactive fields. Audience enforcement, whole-location inheritance, required-field
validation and persistence belong to the caller. See `/dev/components/location-editor`.

### Participant location display

`shared/EventLocation` renders an already-authorized `ParticipantLocation`:
physical building/room/address and map, online join link and labelled CopyCode
meeting ID/passcode, or both for hybrid. `restricted` renders only the public
summary. Privacy belongs at the database projection boundary; never pass editor
settings to participant components. Only HTTP(S) links render. Optional
`showRoom={false}` supports a separate room column; `details={false}` keeps
credentials and address/map in the day header for inherited table locations. See `/dev/components/event-location`.

`Table scrollerLabel="…"` gives the horizontal scroll wrapper a region name and
keyboard focus, allowing arrow-key scrolling without making rows interactive.
Existing tables retain their default behavior. The separated People example at
`/dev/components/table` demonstrates a named scroll region.

CopyCode keeps its 12rem preferred minimum where space permits and shrinks to
its container in narrow location cells. Long values retain the full tooltip and
clipboard value. See the narrow long-passcode example at `/dev/components/copy-code`.

### Shared agenda table

`shared/AgendaDayTable` renders the participant day heading, Time, Item, Building
or online location and Room columns. Place it inside `@container/agenda`
(`data-agenda-container` enables dismissing open actions on resize). At 48rem
container width it expands to four columns; narrower containers show complete
two-line times and muted building/room beneath the item. Optional `actions(item)`
adds secondary small icon buttons in an Actions column. Expanded staff columns
use Time 24%, Item 24%, Building 20%, Room 12%, Actions 20%; participant
column widths stay unchanged. Below the same breakpoint
a native stretched row button opens those actions in a row-anchored Popover.
Escape/outside dismissal returns focus; action handlers own editor transitions
and subsequent focus restoration using the trigger passed to `onSelect`. Only pass authorized presentation data; staff
notes and resource URLs remain in staff features. See `/dev/components/agenda-day-table`
for participant, staff and narrow desktop examples.

### Check-in presentation

StatCard `kind="count"` makes `count` the primary number and renders `of total noun`
as its context; `showRate` appends the rounded percentage. Zero total renders 0%
without changing the existing rate variant's insufficient-data behavior. See
`/dev/components/stat-card` for count, zero, loading and existing variants.
The rate variant accepts optional `detail` text after its count caption to explain
what the count includes (for example, tickets and held offers).

ListRow `variant="compact"` omits artwork and accepts optional `leading`,
`supporting` and `action` slots for time, a status badge and trailing controls.
Names/descriptions wrap and rows grow; the caller provides a labelled list and
library buttons. Default people/organization rows retain their existing layout.
See `/dev/components/list-row`.

ScannerFrame is a full-viewport dark surface with a wrapping header and centred
480px content. ScannerViewfinder supplies a 264px square within the available
width. Callers own capture, lifecycle, selection, permissions and recovery.
See `/dev/components/scanner-frame` for the camera-free preview at all widths.

SelectTrigger `multiline` allows the value to wrap and the outlined trigger to
grow with its content. It uses `rounded-xl`, matching StatCard corners; standard
single-line triggers retain their pill shape. SelectItem `description` adds a muted second line to both the
menu and selected value; use them together. Supply `textValue` when typeahead
should search only the primary label. Default single-line consumers retain their
height and truncation. Keep an associated label or `aria-label` on the trigger.
Enabled Select triggers show a pointer cursor; disabled triggers retain
`cursor-not-allowed`. See `/dev/components/select` for long labels and overnight
date context.


### Statistics surfaces and charts

`StatisticsCard` (`components/shared/StatisticsCard`) composes Card, EmptyState
and shaped Skeletons: compact distributions have a 120px minimum (124px on
wide screens), charts a 290px minimum. Titles remain pinned in loading, empty
and error states; long content can grow the surface. Optional `titleAction`
places a help control immediately to the right of the heading and retains it in
loading/empty/error states; `action` remains the separate data-control slot. Chart
headers wrap that control to another row when space is limited, keeping the
heading and help control together. The compact loaded layout
keeps its title/control in the first column. Center the chart/metric group in
the second column with a full-width, 16rem maximum wrapper and automatic side
margins. Reserve the remaining width beside the non-shrinking donut for metrics,
so selected labels, counts and percentages cannot change the group width or
shift the donut horizontally. Text wraps within its reserved space.

`MetricBadge` (`components/ui/metric-badge`) is a neutral numeric-context pill,
with an optional 16px trend icon. It never communicates success/error status.
Existing StatCard consumers retain their existing API and appearance.

`DistributionChart` (`components/shared/DistributionChart`) draws every segment
using neutral marks, card-coloured boundaries and a primary selection/hover.
`onSelect(label)` optionally lets pointer/touch segment clicks update caller-owned
selection alongside a dropdown. Selecting never replaces other segments or changes the denominator. Its textual
list always includes every label, count, share and selection. Callers can hide
only the visual with `visualClassName`; never hide its accessible equivalent.
Dashboard narrow cards omit the donut under accepted D-14. The donut has explicit
85px chart dimensions, so hiding it never measures a zero-size parent.
Dashboard marks retain the approved pale treatment: unselected donut segments
use `border`, bars use `border-subtle`, and selection/hover stays `primary`.
These pale neutral marks remain an exception to the general 3:1 chart-mark
contrast target, per dashboard decision D-22.
`ChartContainer` (`components/ui/chart`) defaults to responsive measurement and
accepts `initialDimension` for its initial render. Use `responsive={false}` only
when the child chart supplies explicit width/height; configuration, theme colours
and tooltip context remain available in either mode. `ChartConfig` supports
`theme: { light, dark }`; dark overrides target the application’s
`[data-theme="dark"]` ancestor and follow light → dark → light changes. The resizable real dashboard
card at `/dev/components/distribution-chart` demonstrates hide/show and long labels.

`ScrollableBarChart` (`components/shared/ScrollableBarChart`) takes ordered
`ChartPeriod` rows (id, label, nullable count, coverage). Complete zero is a
reported zero; partial counts carry an incomplete marker by default; unavailable/future
periods never become zero-height actuals. Hover, focus and tap show identical
values; a focused/tapped bar retains its value when mouse hover leaves, until
focus moves away. With no bar active, the status line notes only unavailable
(—) and incomplete (*) periods; future periods show their value only when
hovered, focused or tapped. A native horizontal scrollbar can be dragged, arrows step one period
and disable at boundaries, up to seven bars fit when labels/space allow. No
wheel interception, zoom handler or animation. `initialScroll="start"` starts at
the left edge and resets when period IDs change; the default `"end"` preserves
latest-period positioning. `showPartialCoverage={false}` suppresses only partial
annotations across bars, details and accessible data; missing/future markers and
original counts remain intact. `chartPeriodValue(period, false)` shares this
presentation. `ChartPeriodMenu` offers a Yearly
overview and a Monthly submenu of caller-named reporting years, using the shared
DropdownMenu and Button controls. Caller order is preserved; Club Members
supplies academic years newest first. Feature code owns reporting semantics.

See `/dev/components/statistics-card` for imports and narrow/wide, selection,
Unknown, missing/partial/zero/future, loading and error examples, plus explicit
light/dark configuration in responsive and fixed sizing modes. The gallery's
theme/density controls apply; keyboard/touch work without hover or motion.

### Event preview and quick links

`EventBanner` supplies a fixed 200px decorative image frame with a configured
header-colour or calendar fallback, including failed image URLs. Hover scales
only the artwork by 5%; the functional `duration-slow` token keeps admin motion
within the library budget. Reduced motion disables scaling and transitions.

`EventPreview` composes that banner, a bordered Card, a wrapping linked title,
StatusBadge slot, labelled icon facts and caller-owned actions. At phone widths
actions stack; from `sm` they use two columns. Content grows without clipping.
`EventPreviewSkeleton` reserves the banner, details and action shapes. Domain
state, publication, destination availability and action behaviour stay with callers.
The existing square EventCard remains the list/timeline component.

`QuickLink` centres a service icon and left-aligned title/subtitle. Enabled links
open externally; a missing URL disables navigation and exposes an availability
tooltip on hover and keyboard focus. Phone tiles are at least 60px tall with a
20px icon; wider tiles use a 30px icon and at least 68px height. Labels wrap.
See `/dev/components/event-preview`, `/dev/components/event-banner` and
`/dev/components/quick-link` for wide/narrow, loading, missing/broken image,
empty/error and disabled examples under the gallery theme/density controls.


### Grouped action search

`shared/ActionSearch` composes SearchField and a non-modal anchored Popover for
navigation commands. The caller controls query, open state, groups, lookup states
and selection; it owns authorization, recents and destinations. Item IDs must be
unique across groups. Optional leading icons and descriptions support typed
results. Disabled options remain visible with an explanation and are skipped by
keyboard navigation. No action executes until a row is selected.

Input focus stays in the combobox: arrows move the active descendant, Enter
selects, Escape dismisses while preserving text, and Tab/outside interaction
dismisses; when a context or retry button is present, Tab first reaches that
control. Popup buttons follow their visual order; Shift+Tab from the first
returns to the input, and Tab from the last returns to the input and closes
the popup. An optional `contextAction` provides scoped
back navigation with focus restoration. Clear restores input focus. Async callers must remove stale options
while loading. The live status provides loading, empty and error/retry feedback;
retry restores input focus. Menus match anchor width, stay within the viewport
and scroll with available height; rows wrap and retain phone touch targets.
SearchField and SearchableDropdown retain their existing contracts. See
`/dev/components/action-search` for Recent/Suggested, typed/long results, narrow,
loading, empty and retry examples with gallery theme/density controls.
