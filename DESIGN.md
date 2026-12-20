# Chat Net design

This file has the design rules and a map of where every piece of the
interface lives. Read it before changing how the app looks.

## The look: calm, minimal messaging

The visual direction comes from the **UI and Design Reference Catalog**.
Following its rules, we kept the project's own stack (React + plain CSS)
and built one coherent system. We did not add libraries or copy another
product's brand.

- The **content comes first**. Surfaces are flat and solid, borders are
  thin, and the only decoration is one accent colour.
- There is **one accent** (indigo `#5b5bd6`). It marks what you can act on:
  buttons, your own messages, links, unread counts, the selected tab.
- **Dark and light mode** use the same names for every colour. Only the
  values change (`tokens.css`).
- **Motion is short and quiet**: 120–200 ms fades and slides. It switches off
  when the device asks for reduced motion.
- **Readable**: text colours meet WCAG AA contrast in both modes. Keyboard
  users always get a visible focus ring.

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

| Token | Dark | Light | Used for |
| --- | --- | --- | --- |
| `--bg` | `#0e0f11` | `#f6f6f7` | Page and chat background |
| `--surface` | `#16171a` | `#ffffff` | Sidebar, headers, composer, dialogs, menus |
| `--surface-2` | `#1d1e22` | `#f1f1f3` | Cards, inputs, received bubbles (dark) |
| `--surface-3` | `#26272c` | `#e7e7ea` | Hover and pressed |
| `--border` / `--border-strong` | `#2a2b30` / `#3a3b41` | `#e4e4e7` / `#d4d4d8` | Lines and outlines |
| `--text` / `--text-2` | `#ececef` / `#c4c5cb` | `#18181b` / `#3f3f46` | Main and secondary text |
| `--muted` | `#8b8d96` (5.4:1) | `#63636e` (5.9:1) | Labels, times, hints |
| `--accent` | `#5b5bd6` (white text 5.4:1) | same | Buttons, sent bubbles, selection |
| `--accent-text` | `#a5a6f6` | `#4747c2` | Accent-coloured text and links |
| `--accent-soft` | indigo at 16% | indigo at 10% | Selected chips, highlighted rows |
| `--danger` / `--success` / `--warning` | red / green / amber | same, with darker text colours | Status |
| `--bubble-in` | `--surface-2` | `#ffffff` | Received messages |
| `--bubble-out` | `--accent` | same | Your messages |
| `--r-sm … --r-pill` | 8, 12, 16, 20, 999 px | same | Corner radius |
| `--shadow-sm/md/lg` | soft black | soft grey | Bubbles, menus, dialogs |
| `--fs-xs … --fs-xl` | 11.5, 13, 14.5, 16, 20 px | same | Font sizes |
| `--fast` / `--normal` | 120 / 200 ms | same | Transition speed |

**Premium themes** (`<html data-theme="ocean">` etc.) only change
`--accent`, `--accent-hover`, `--accent-text` and `--accent-soft`. Their ids
match `THEMES` in `components/Premium.jsx`.

**Light / dark**: `components/ThemeToggle.jsx` sets `<html data-mode="light">`.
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
