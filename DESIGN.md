# Chat Net — Design System: Clean 3D + Liquid Glass

This file covers the visual layer only. API endpoints, Socket.io events, WebRTC
signalling, auth flows, database schemas and route paths are not part of it and
must not change for a design update.

## Audit: where the UI lives

| Area | Files |
| --- | --- |
| Client stack | React 18 + Vite 6, plain CSS (no Tailwind, no animation library) |
| Global styles | `client/src/styles.css`: the older layered theme. Its hard-coded white fills and text now use the `--tint` / `--on` tokens so light mode works |
| **Design system layer** | `client/src/glass.css`: tokens, primitives, every screen. Imported after `styles.css` in `main.jsx` |
| Admin styles | `client/src/admin/admin.css` (base) + `client/src/admin/admin-glass.css` (design system layer) |
| Layout shells | `App.jsx` → `AuthPage` / `ChatApp` → `Sidebar` (header, search, list, `Dock`) + `ChatWindow` (header, messages, composer) |
| Shared primitives | `Avatar`, `Modal`, `Icons`, `Logo3D`, `ThemeToggle`, `.btn-primary`, `.icon-btn`, `.modal-card`, `.acc-card`, `.chip-row` |
| Theme switch | `components/ThemeToggle.jsx` sets `<html data-mode="light|dark">`, saves it to `localStorage.chatnet_mode`, and runs before first paint |
| Premium themes | `<html data-theme="aurora|ocean|…">`. These still work and tint the ambient light |

**How the layers win:** every rule in `glass.css` and `admin-glass.css` starts
with `:root`, so it outranks the same selector in the older files. Visual
properties carry `!important` where the older layer also used it.

## Tokens

### Canvas and ambient light
| Token | Dark | Light |
| --- | --- | --- |
| `--lg-canvas` | `#09090B` | `#F4F4F6` |
| `--lg-canvas-2` | `#111114` | `#FFFFFF` |
| `--lg-ambient-a/b/c` | iris 20% · sky 8% · peach 7% | iris 14% · sky 10% · peach 10% |

The three ambient lights are big radial gradients, blurred 90px, drifting slowly
behind the glass. They are there so the frost has something to bend. They are
never strong enough to tint text.

### Glass fills
| Token | Use | Dark | Light |
| --- | --- | --- | --- |
| `--lg-glass-1` | recessed: sidebar, inputs, wells | white 3.5% | white 55% |
| `--lg-glass-2` | cards, rows, chips | white 5.5% | white 72% |
| `--lg-glass-3` | raised: hover, active row, received bubble | white 8.5% | white 92% |
| `--lg-glass-bar` | headers, composer, dock | `rgba(17,17,20,.72)` | white 74% |
| `--lg-glass-solid` | menus, modals, AI panel, toasts | `rgba(22,22,27,.82)` | white 90% |

Blur: `--lg-blur` = `blur(20px) saturate(150%)`. Floating surfaces use 24–28px.
On phones the bar and solid fills get more opaque. Browsers that can't blur get
near-solid fills. Menus that open inside a blurred bar (`.chat-menu`,
`.attach-menu`, `.avatar-menu`) are solid, because Chrome can't blur twice.

### Lines and light
- `--lg-line` white 8% / ink 8% · `--lg-line-strong` white 14% / ink 13%
- `--lg-spec`: the 1px specular edge, `inset 0 1px 0 rgba(255,255,255,.12)` plus a fainter left edge
- `--lg-spec-strong`: the same edge at 22%, for floating surfaces

### Depth (Z-axis)
| Token | Use |
| --- | --- |
| `--lg-z1` | rows, chips, bubbles |
| `--lg-z2` | active row, cards on hover, KPI tiles |
| `--lg-z3` | dock, menus, welcome card |
| `--lg-z4` | modals, auth card, AI panel, toasts |
| `--lg-inset` | recessed inputs and wells |

Every elevated surface pairs one `--lg-zN` with a specular edge.

### Text (WCAG AA checked)
| Token | Dark | Light |
| --- | --- | --- |
| `--lg-text` | `#FAFAFA` | `#0A0A0B` |
| `--lg-text-2` | `#D4D4D8` | `#27272A` |
| `--lg-muted` | `#A1A1AA` (7.3:1 on `#111114`) | `#52525B` (7.0:1 on `#F4F4F6`) |
| `--lg-faint` | `#71717A` (timestamps and placeholders only) | `#71717A` |

### Accent: iris
- `--lg-accent-grad`: `#7A6DF5 → #6253E5 → #5546DA` (top to bottom, for a beveled look). White text on it is ≥ 5:1.
- `--lg-accent-text`: `#A99CFF` dark (8:1), `#4F3FD6` light (6.3:1), for links, unread counts, active labels.
- `--lg-accent-soft` / `--lg-accent-ring`: selected chips, focus rings.
- Status: online `#34D399`, danger `#F43F5E`, warn `#FBBF24`.
- Warm peach `#F0C38E` is now only for the brand mark and Premium.

### Shape, type, motion
- Radii: 8 · 12 · 16 · 22 · 28 · pill
- Type: **Plus Jakarta Sans** 600–800 for headings and numbers (tracking −0.02em), **Inter** 400–700 for body. `tabular-nums` on timestamps, badges, counters and admin metrics.
- Spring: `--lg-spring` = `cubic-bezier(.34,1.56,.64,1)`. Ease: `--lg-ease` = `cubic-bezier(.2,.8,.2,1)`.
- `prefers-reduced-motion` turns all animation off.

## Component rules

- **Primary button:** iris gradient, inner top highlight and bottom shade. Hover lifts 1px. Press: `translateY(1px) scale(.97)` with an inset shadow (the shadow compresses).
- **Icon button:** 12px radius. Hover shows a 7% tint. Press scales to .92.
- **Input:** a recessed well (`glass-1` + `--lg-inset`). Focus shows the accent border and a 4px soft ring. Placeholders use `--lg-faint`.
- **Glass card** (`.acc-card`, `.profile-field`, study tiles, call rows): `glass-2` + z1 + spec. Hover lifts 3px to `glass-3` + z2.
- **Chips:** pill, `glass-2`. Selected: accent-soft fill, accent ring, accent text.
- **Avatar:** inner highlight and bottom shade. Online dot is mint with a soft glow ring.
- **Badge:** iris gradient pill with tabular numbers. The dock badge is danger red.
- **Modal:** `glass-solid` + z4. Opens with the `lgModalIn` spring (rise + scale from .96). The backdrop is a 6px blur.
- **Skeleton:** `.skeleton` on any block gives a shimmer.

## Screens

1. **Auth:** a floating glass card that rises in on a spring, the ambient light behind it, the floating-bubble canvas at 28% opacity, a 3D peach brand tile, a pill tab switch, and the light/dark toggle top-right.
2. **Chat workspace:** a recessed glass sidebar. Rows lift on hover. The active row gets a raised card with an iris edge. The dock floats and spans the sidebar width (labels no longer cut off). Received bubbles are frosted glass and sent bubbles are beveled iris, both with spring pop-in. Day pills are glass. The composer is a glass bar with a pill well. The light/dark toggle sits in the sidebar header.
3. **Calls:** iris glow from the top on obsidian, translucent control pill, round 3D buttons (glass, white "on", red decline, green accept), rounded self-view.
4. **AI:** the iris floating button with a pulse ring, a glass panel that opens on a spring, raised suggestion cards, and segmented controls in a recessed track.
5. **Admin (dark only):** bento KPI grid (the first tile is double width with a 40px number), tabular numbers, one palette for the charts, tables with frosted sticky headers and zebra rows, pill status badges with a dot, iris buttons, glass toasts and drawers.

## Changing the design
- Change tokens in `glass.css` §1. Don't hard-code new colours in components.
- New surfaces should use the glass and depth tokens plus the specular edge.
- Check both modes. Light mode flips `--tint` (`255,255,255` → `9,9,11`) and `--on`.
