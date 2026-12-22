# Chat Net design

This file has the design rules and a map of where every piece of the
interface lives. Read it before changing how the app looks.

## The look: "Soft Bento"

Picked from three directions drawn on a design canvas (Midnight Violet,
Fresh Green, Soft Bento). Plain React + CSS, no extra libraries.

- **Cards on a soft page**: on desktop the sidebar and the open chat are
  separate white cards with 24 px corners, floating on a lavender page with
  16 px of space around them (`--gap`). On phones they fill the screen.
- **Ink and coral**: your messages are dark ink (`--ink`); buttons, links,
  unread times and selection use coral (`--accent` `#ff8a5c`) with ink text
  on top. Unread counts are small ink pills.
- **Rounded-square avatars** (`--r-avatar`) and big soft corners everywhere.
- **Font**: DM Sans.
- **Light is the default**. The sun/moon switch turns on dark mode, where
  the cards go ink-dark and your messages turn coral.
- **Readable**: text colours meet WCAG AA contrast in both modes. Motion is
  120–200 ms and switches off for reduced motion.

## Where things live

### Pages
| Page | HTML | Entry | Notes |
| --- | --- | --- | --- |
| Chat app | `client/index.html` | `client/src/main.jsx` → `App.jsx` | Styles: `client/src/styles/` |
| Admin panel (`/admin`) | `client/admin.html` | `client/src/admin/main.jsx` → `AdminApp.jsx` | Separate page with its own styles. Not affected by the chat app styles. |

The server sends `admin.html` for `/admin…` and `index.html` for every
other path (`server/src/index.js`). In development, `vite.config.js` does
the same.

### Chat app styles (`client/src/styles/`)
`index.css` loads them in this order:

| File | What's in it | Look here when… |
| --- | --- | --- |
| `tokens.css` | Every colour, radius, shadow, font size and speed. Light-mode values. Premium accent themes. | A colour or size is wrong everywhere, light mode looks off, or you want a new theme |
| `base.css` | Page reset, font, scrollbars, focus ring, shared animations, reduced motion | The whole page scrolls, fonts look wrong, or the focus ring is missing |
| `components.css` | Buttons, form fields, avatar, badges, chips, switches, dialogs, pop-up menus, list rows, panel header, toast, photo viewer, cookie notice | Any button, input, dialog or menu looks wrong |
| `auth.css` | Login / sign-up card, captcha, code boxes, password rules, Google button, "Raise a concern" | The login page |
| `layout.css` | App frame, sidebar, sidebar header, bottom tab bar, phone layout | Columns, the tab bar, or phone vs desktop layout |
| `chat.css` | Open chat: header, message list, bubbles, voice messages, stickers, reactions, message menu, reply bar, composer, recording | Anything inside an open chat |
| `chat-attachments.css` | Emoji/GIF/sticker picker, camera, view-once, cropper, polls, to-dos, expense split, location, files, scheduled messages, forward and report dialogs | Something you send or attach |
| `panels.css` | Profile and settings, support, new group and group info, status/stories, starred, mood/focus/PIN | Any screen that opens in the sidebar |
| `calls.css` | Full-screen call and the Calls tab | Calls |
| `study.css` | Study tab, Study Buddy, homework, focus timer, lecture notes, quizzes, study rooms | The Study tab |
| `ai.css` | AI ✦ button, AI panel, AI dialogs | The AI helper |
| `premium.css` | Premium badge, Premium page, plans, limit meters, theme picker | Premium |

Every component file (`client/src/components/*.jsx`) starts with a short
comment. The comment says what the component does and which stylesheet
styles it. To fix a screen, open its component, read the comment, then go to
that file. Search it for the `className` you see in the component.

### Admin panel styles (`client/src/admin/`)
| File | What's in it |
| --- | --- |
| `admin-base.css` | Base rules the admin panel was built on: reset, tokens, login form, captcha, code boxes, avatars, skeletons. These were copied unchanged from the old global stylesheet, so the admin panel looks exactly as before. |
| `admin.css` | Admin layout and pages |
| `admin-glass.css` | Admin look: cards, KPI grid, tables, badges, Meetings |

## Tokens (in `tokens.css`)

| Token | Light (default) | Dark | Used for |
| --- | --- | --- | --- |
| `--bg` | `#efedf8` lavender | `#0e0d15` | The page behind the cards |
| `--surface` | `#ffffff` | `#181724` | The cards: sidebar, chat header, composer, panels, dialogs |
| `--surface-2` / `--surface-3` | `#f4f3fa` / `#ebe9f5` | `#222131` / `#2c2a3e` | Inputs, chips, hovered and selected rows |
| `--chat-bg` | `#faf9fe` | `#13121c` | Behind the messages |
| `--border` / `--border-strong` | `#ebe9f3` / `#d9d6e6` | `#2a2839` / `#3a3850` | Lines |
| `--text` / `--text-2` / `--muted` | `#1c1b29` / `#3f3d52` / `#6a6880` | `#eeedf7` / `#c9c7da` / `#9a98b0` | Main, secondary and hint text |
| `--ink` | `#1c1b29` | `#2c2a3e` | Dark blocks |
| `--accent` / `--on-accent` | `#ff8a5c` / ink | same | Buttons, send, selection |
| `--accent-text` | `#b3441a` | `#ffa680` | Coral-coloured text and links |
| `--accent-soft` | `#fff1e8` | coral at 14% | Notes, highlighted chips |
| `--bubble-in` | `#ffffff` | `--surface-2` | Received messages |
| `--bubble-out` | `--ink` (white text) | `--accent` (ink text) | Your messages |
| `--badge-bg` | `--ink` | `--accent` | Unread-count pills |
| `--tick-read-out` | `#93c5fd` | `#1e40af` | Blue read ticks inside your bubbles |
| `--r-sm … --r-xl`, `--r-avatar` | 10, 14, 20, 24 px, 32% | same | Corners |
| `--gap` | 16 px | same | Space around the desktop cards |
| `--fs-xs … --fs-xl` | 11.5, 13, 14.5, 16, 20 px | same | Font sizes |

**Premium themes** (`<html data-theme="ocean">` etc.) change the accent
colours and set `--on-accent` to white (their accents are dark). Their ids
match `THEMES` in `components/Premium.jsx`.

**Light / dark**: light is the default; `components/ThemeToggle.jsx` sets
`<html data-mode="dark">` when the user picks dark.
`main.jsx` applies the saved choice before the first paint, so the page never
flashes the wrong colours.

## Component rules

- **Buttons**: `.btn-primary` is the main action, an accent fill. Add `.small`
  for a compact one and `.light` for a neutral one. `.link-btn` is a text
  button. `.icon-btn` is a 40 px square holding one icon. `.danger` turns any
  of them red.
- **Fields**: every input, select and textarea has a default look through a
  zero-weight `:where()` rule in `components.css`. A specific style always
  wins. Fields inside search bars or the composer turn the border and shadow
  off on purpose.
- **Lists**: `.row` holds an avatar, then `.row-body` with `.row-top`
  (`.row-name`, `.row-time`) and `.row-bottom` (`.row-preview`, `.badge`).
- **Panels**: `.panel` > `.panel-header` (64 px, back button and title) +
  `.list`.
- **Dialogs**: `Modal.jsx` renders `.modal-back` > `.modal-card`. Use
  `.modal-title` for the heading.
- **Menus**: `.chat-menu`, `.attach-menu`, `.avatar-menu`, `.msg-menu` share
  one look (surface, border, shadow).
- **Chips**: `.chip-row` > `button`. Add `.on` to the selected one.
- **Things that stay dark**: the call screen, the camera, the story viewer
  and study rooms show video or photos. They are dark in both modes, and
  their icons use `color: inherit`.

## Adding something new

1. Use tokens only. A new hard-coded colour breaks light mode and themes.
2. Put the rules in the file for that area, under a comment that names the
   component.
3. Check it in dark and light mode, on a phone width (~400 px) and on a
   desktop width.
