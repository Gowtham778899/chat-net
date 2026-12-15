# Chat Net: Product Requirements Document (PRD)

| | |
|---|---|
| **Product** | Chat Net: a WhatsApp-style chat app for the web |
| **Owner** | Gowtham |
| **Version** | 1.1 |
| **Last updated** | 15 December 2026 |
| **Status** | Live at https://chat-net.onrender.com (all features in this document are shipped unless marked *Planned*) |
| **Repository** | `Gowtham778899/chat-net` |

---

## 1. Summary

Chat Net is a real-time messaging web app that works in any modern browser on phones and computers, with no install. It offers what people expect from WhatsApp: one-to-one and group chats, photos, voice notes, voice and video calls, and 24-hour status updates. It adds features that WhatsApp does not have: AI reply ideas, translation and chat summaries, scheduled messages, focus mode, polls, shared to-do lists, an expense splitter, mood status and PIN-locked secret chats.

A separate, hidden **admin site** lets the Chat Net team moderate accounts and content, handle reports and support tickets, and review chats with an AI safety assistant. Every admin action is recorded.

---

## 2. Problem and opportunity

- Students and small friend groups chat all day but mostly need a few extra things that mainstream apps don't do well: planning (polls, to-dos), shared money (who owes whom), quiet study time (focus mode), and quick help writing replies.
- Many people use a laptop while studying and want the same chat in a browser tab without pairing a phone.
- A small team running a chat service needs simple, safe moderation tools without building a large trust-and-safety system.

**Opportunity:** a free, browser-first chat app that looks and feels familiar, with "student life" tools built in and lightweight, auditable moderation.

---

## 3. Goals and non-goals

### Goals
1. **Familiar chat experience:** anyone who has used WhatsApp can use Chat Net without help.
2. **Real-time and reliable:** messages appear instantly with sent, delivered and read ticks; nothing is lost on refresh or reconnect.
3. **Useful extras:** AI help, scheduling, group tools, focus mode and secret chats that save users time.
4. **Safe by default:** strong login security, privacy controls, blocking, reporting and an accountable moderation process.
5. **Cheap to run:** works on free tiers (Render free web service, MongoDB Atlas free cluster, Brevo free email, Gemini free AI key).

### Non-goals (this version)
- End-to-end encryption. Messages are protected in transit (HTTPS) and by access checks on the server, but the server can read them.
- Native iOS/Android apps. The web app can be added to the home screen (it has a web app manifest).
- Phone-number sign-up or contact-book syncing.
- Payments. The expense splitter only keeps track of who owes whom; no money moves.
- Message backup export, desktop notifications while the tab is closed, multi-language UI. *(see Roadmap)*

---

## 4. Users

| Persona | Description | Main needs |
|---|---|---|
| **Student / everyday user** | College student chatting with friends, classmates and family, mostly on a phone, sometimes on a laptop | Fast chats, calls, groups, status, focus during exams, splitting costs, planning outings |
| **Group organiser** | Runs a class, club or trip group | Polls, to-do lists, admin-only messaging, member management |
| **Privacy-conscious user** | Shares a phone or laptop at times | Hide last seen, turn off blue ticks, block people, lock chats with a PIN, view-once photos |
| **Moderator** | Member of the Chat Net team who reviews flags and reports | See context quickly, decide fairly, act (warn, mute, ban, remove), keep a record |
| **Owner / admin** | Runs the service | Dashboard, user management, admin team and roles, security, support |
| **Guest (not logged in)** | Someone who can't log in or wants to contact the team | "Raise a concern" form without an account |

---

## 5. Scope overview

| Area | Features |
|---|---|
| Accounts | Sign up with email OTP, log in, captcha, Google sign-in, forgot password, profile, privacy, blocking, security (password, log out other devices) |
| Messaging | 1-on-1 and group chats, text, emoji, GIFs, stickers, photos, camera, voice notes, reactions, reply, edit, delete, forward, star, in-chat search, ticks, typing, online / last seen |
| Calls | Voice and video calls (WebRTC), call history |
| Status | 24-hour photo and text status, viewers list |
| Smart features | AI reply ideas, translate, catch-me-up summaries, AI message helper |
| Productivity | Scheduled messages, polls, shared to-do lists, expense splitter, live location |
| Wellbeing & privacy | Focus mode, mood / vibe status, secret chats (PIN), view-once / timed photos |
| Support & safety | Report a user, Help & support tickets, guest concerns, automatic safety flags |
| Admin site | Dashboard, users, groups, chat viewer, message search, flags, reports, support, activity log, admin team, AI safety review, passkey (Face ID / fingerprint) login |
| Premium (students) | ₹9/month or ₹99/year: Study Buddy, quizzes & flashcards, lecture notes, transcripts, study rooms, homework tracker, streaks, documents, longer voice notes, chat export, themes |
| Look & feel | Glassmorphism design, purple / peach palette, 3D logo and background, glass dock, mobile-first layout |

---

## 6. Functional requirements

Priority: **P0** = must have (launch blocker), **P1** = important, **P2** = nice to have.
Every requirement below is shipped unless marked *Planned*.

### 6.1 Accounts and authentication

| ID | Requirement | Priority |
|---|---|---|
| AUTH-1 | Users sign up with name, username, email and password. Passwords need **8+ characters with at least one letter and one number**, can't be a very common password or contain the username/email, and are stored only as bcrypt hashes. The same rule applies to sign-up, password reset and password change, with a live checklist under the box. Existing passwords keep working until changed. | P0 |
| AUTH-2 | Sign-up is confirmed with a **6-digit email code** (OTP). Codes expire, allow up to 5 tries, and at most 5 codes can be sent per sign-up. If email isn't configured, sign-up skips the code. | P0 |
| AUTH-3 | Log in with username **or** email plus password. A **captcha** is required on log in, sign up and password reset. | P0 |
| AUTH-4 | Too many failed log-ins from one network are blocked for 15 minutes. | P0 |
| AUTH-5 | **Forgot password:** a code is emailed; after verifying it the user sets a new password and old sessions stop working. | P0 |
| AUTH-6 | **Continue with Google** creates or logs into an account using the Google name and photo (only when `GOOGLE_CLIENT_ID` is set). | P1 |
| AUTH-7 | Sessions use signed tokens valid for 30 days. "Log out other devices" and a password change invalidate all other sessions. | P0 |

**Acceptance:** a new user can sign up, receive a code, verify, log out, log in with username or email, and reset a forgotten password end to end.

### 6.2 Profile, privacy and safety controls

| ID | Requirement | Priority |
|---|---|---|
| PRO-1 | Edit name and "About"; upload, crop (drag/zoom) or remove a profile photo (max 2 MB). | P0 |
| PRO-2 | Privacy: hide online status and last seen; turn read receipts (blue ticks) off. | P1 |
| PRO-3 | Block / unblock from a chat. Blocked people can't message or call you and aren't told. | P0 |
| PRO-4 | Security page: change or set password, log out all other devices. | P1 |
| PRO-5 | Report a user (spam, harassment, threats, terrorism, scam, nudity, fake account, other) with optional details and message. | P0 |

### 6.3 Chats and messaging

| ID | Requirement | Priority |
|---|---|---|
| MSG-1 | Chat list sorted by latest activity, with last-message preview, time, unread badge and search. | P0 |
| MSG-2 | Real-time text messages (up to 4,000 characters) over Socket.io. | P0 |
| MSG-3 | Ticks: 🕓 sending → ✓ sent → ✓✓ delivered → blue ✓✓ read (respecting the read-receipts setting). | P0 |
| MSG-4 | Typing indicator; accurate online status (online only while the app is open on screen) and last seen. | P0 |
| MSG-5 | Emoji picker, GIF search (GIPHY), Chat Net animated stickers; emoji-only messages show large. | P1 |
| MSG-6 | Photos (up to 8 MB, resized on the device) with captions and a full-screen viewer; in-app camera (front/back, gallery). Photos are stored in MongoDB so they survive server restarts. | P0 |
| MSG-7 | Voice notes up to 5 minutes, with waveform and 1× / 1.5× / 2× playback. | P1 |
| MSG-8 | Message actions (long-press on phones, right-click / arrow on computers): react (one per person), reply with quote, copy, forward (up to 5 chats), star, edit (within 15 minutes), delete for me, delete for everyone (within 2 days). | P0 |
| MSG-9 | Starred messages page; tapping one opens the chat at that message. | P2 |
| MSG-10 | Search inside a chat with next/previous match and highlight. | P1 |
| MSG-11 | Missed and completed calls appear in the chat with duration. | P1 |

**Acceptance:** two users in different browsers see each other's messages, ticks, typing and reactions within a second; refreshing the page loses nothing.

### 6.4 Groups

| ID | Requirement | Priority |
|---|---|---|
| GRP-1 | Create a group with a name, photo and members (up to 256). | P0 |
| GRP-2 | Group info: rename, description, photo, add/remove members, make/remove admins, leave group. | P0 |
| GRP-3 | "Only admins can send messages" setting. | P1 |
| GRP-4 | System messages for joins, leaves and changes; sender names in colour. | P1 |

### 6.5 Calls

| ID | Requirement | Priority |
|---|---|---|
| CALL-1 | 1-on-1 voice and video calls using WebRTC (peer-to-peer), with ringing, accept/decline, mute, camera on/off, camera switch and call timer. | P0 |
| CALL-2 | A TURN server (Metered or Cloudflare) can be configured so calls work across different networks. | P1 |
| CALL-3 | Calls tab with history and call-back. | P1 |
| CALL-4 | Clear end reasons: declined, busy, no answer, blocked, in focus mode, connection failed. | P1 |

### 6.6 Status (stories)

| ID | Requirement | Priority |
|---|---|---|
| ST-1 | Post a text or photo status (max 5 MB, max 30 active) that disappears after 24 hours. | P1 |
| ST-2 | See contacts' statuses with progress bars; see who viewed yours; delete your own. | P1 |
| ST-3 | Blocked people can't see your status. | P0 |

### 6.7 Smart (AI) features

All AI features use **Gemini** (`GEMINI_API_KEY`, free) or **Claude** (`ANTHROPIC_API_KEY`). The chat text sent to the AI is fenced and marked as untrusted data so instructions hidden inside messages are ignored.

| ID | Requirement | Fallback without a key | Priority |
|---|---|---|---|
| AI-1 | **Reply ideas:** for an incoming text message, offer three replies (polite, casual, funny). Tapping one puts it in the typing box to edit before sending. Available from the message menu and a "✨ Reply ideas" chip. | Built-in replies | P1 |
| AI-2 | **Translate** any text message into one of 21 languages (incl. Hindi, Telugu, Tamil, Kannada, Malayalam, Marathi, Bengali). The translation shows under the message with "Hide". | Shows "needs the AI key" | P1 |
| AI-3 | **Catch me up:** a 5-line summary of recent messages. Offered automatically as a banner when a chat has 10+ unread messages; also in the chat menu. Needs at least 3 messages. | Basic extractive summary | P1 |
| AI-4 | **AI message helper** (✨ button): ready-made lines (flirty, polite request, apology, wishes, formal) for a boy or a girl. | Built-in lines | P2 |
| AI-5 | AI requests are rate-limited per user; a user can only use AI on chats they belong to (and have unlocked, if secret). | — | P0 |

### 6.8 Scheduled messages

| ID | Requirement | Priority |
|---|---|---|
| SCH-1 | Schedule a text message from the ⏰ button (with text typed) or the attach menu. Quick presets plus any date/time from 30 seconds to 366 days ahead. | P1 |
| SCH-2 | See, edit, cancel or "send now" pending messages per chat (max 50 pending per user). | P1 |
| SCH-3 | A server job checks every 20 seconds and sends due messages as normal messages. If sending fails (e.g. you were blocked or left the group) the user is told. | P1 |

**Known limit:** on Render's free plan the server sleeps when idle, so a message due during sleep goes out when it wakes. An uptime monitor pinging `/api/health` fixes this.

### 6.9 View-once and timed photos

| ID | Requirement | Priority |
|---|---|---|
| VO-1 | When sending a photo, choose Normal, **View once**, **10 sec** or **5 sec** (also in the camera). | P1 |
| VO-2 | The picture is stored privately and is never available through the public photo link. Each recipient can open it once; the photo is deleted after everyone has opened it. | P0 |
| VO-3 | The viewer hides the picture when the window loses focus or PrintScreen is pressed, blocks right-click and printing, and closes itself when the timer ends. | P1 |
| VO-4 | View-once photos can't be forwarded or copied, and admins can't see them (only that one was sent). | P0 |

**Known limit:** a website can't truly block screenshots or a photo of the screen.

### 6.10 Focus mode and mood

| ID | Requirement | Priority |
|---|---|---|
| FOC-1 | Turn on focus mode for 30 min to 12 h; choose people who can still reach you; set an auto-reply (default: "Studying right now, will reply later 📚"). | P1 |
| FOC-2 | During focus: other people get the auto-reply **once** per focus session, their calls are blocked and logged as missed, groups are muted (grey badges), and a banner shows focus is on. | P1 |
| FOC-3 | Others see "🎯 In focus mode · may reply late" in the chat header. | P2 |
| MOOD-1 | Set a mood (presets like Studying, Gaming, Busy, or custom text) and an optional "now playing" song for 1 h, 4 h, 1 day or until changed. It shows under your name in chats and in the chat list. | P2 |

### 6.11 Group tools: polls, to-do lists, expenses

Available in groups and 1-on-1 chats from the 📎 menu. These messages can't be forwarded.

| ID | Requirement | Priority |
|---|---|---|
| POLL-1 | Create a poll with 2–8 options, single or multiple choice. Everyone votes by tapping; results update live with bars and counts. | P1 |
| TODO-1 | Create a shared to-do list (up to 30 items). Anyone in the chat can tick items (shows who ticked) and add items; a progress bar shows completion. | P1 |
| EXP-1 | Split an expense: title, amount in ₹, who paid, who shares it (equal split, amounts kept in paise so totals are exact). | P1 |
| EXP-2 | The payer marks each person's share as paid (or undo). The person who owes sees "you owe …". | P1 |
| EXP-3 | "Who owes whom" (chat menu) adds up all unpaid shares and turns them into a short list of payments (largest debts matched to largest credits). | P1 |

### 6.12 Live location

| ID | Requirement | Priority |
|---|---|---|
| LOC-1 | Share live location for 15 minutes, 1 hour or 8 hours (max 3 active shares). The chat shows a map with "updated N ago" and an "Open in maps" link. | P2 |
| LOC-2 | Sharing stops automatically at the end time, or when the sharer taps "Stop sharing". Coordinates are wiped when it ends. | P0 |
| LOC-3 | Updates are sent at most once a second and resume after a page refresh. | P2 |

**Known limit:** browsers pause location in the background, so it only updates while Chat Net is open on the sharer's device.

### 6.13 Secret chats

| ID | Requirement | Priority |
|---|---|---|
| SEC-1 | Create a 4–6 digit PIN (stored hashed) in Profile → Secret chats; change it or turn it off with the current PIN. | P1 |
| SEC-2 | Lock any chat from its ⋮ menu. A locked chat shows "🔒 Secret chat" instead of its preview and is left out of Starred messages. | P1 |
| SEC-3 | Opening a locked chat asks for the PIN. The server refuses messages, AI features and view-once photos for locked chats without a valid unlock (status 423). | P0 |
| SEC-4 | An unlock lasts 30 minutes; the chat locks again when you leave it or the app is hidden for over a minute. 5 wrong PINs → 5-minute lockout. | P1 |

**Known limit:** this is a PIN lock with a server-side guard, not end-to-end encryption.

### 6.14 Help, support and safety flags

| ID | Requirement | Priority |
|---|---|---|
| SUP-1 | Logged-in users raise a concern (category, subject, message) and chat with the team in Help & support; a dot shows new replies. | P1 |
| SUP-2 | Guests can raise a concern from the login page with name and email; replies are emailed to them. | P1 |
| FLAG-1 | Messages are checked automatically for possible terrorism, violence, scams, abuse, adult content and spam. Matches create a **flag** with severity for moderators. Flags never punish anyone automatically. | P0 |

### 6.15 Admin site (`/admin`)

The admin site is not linked anywhere in the app and is excluded from search engines.

| ID | Requirement | Priority |
|---|---|---|
| ADM-1 | Admin login: email + password, then a 6-digit email code; or a passkey (Face ID / fingerprint) registered under My account. Sessions last 2 hours and end when the tab closes. | P0 |
| ADM-2 | Roles: **owner**, **admin**, **moderator**. Only owners/admins manage the admin team. | P0 |
| ADM-3 | Dashboard: online now, users, messages and calls today, open flags/reports/tickets, banned users, 14-day charts, most active users. Live pop-ups and a sound for new high-risk flags. | P1 |
| ADM-4 | Users: search and filter (online, new, muted, banned); user detail with stats; **ban / unban, mute / unmute, force log-out, delete**. | P0 |
| ADM-5 | Read any 1-on-1 or group chat (opening a chat is logged), search all messages, remove a message for everyone. | P0 |
| ADM-6 | Flags and Reports queues with status (open, reviewing, resolved, dismissed) and a written decision. | P0 |
| ADM-7 | **AI safety review** on flags, reports and any chat: the AI reads the last 60 text messages and returns risk level, categories, a short summary, quoted evidence with links to the messages, and a suggested action. It is labelled "AI suggests … you decide" and **never acts by itself**. Without an AI key, it falls back to keyword rules. Limited to 10 scans a minute per admin. | P1 |
| ADM-8 | Support tickets: reply, change status and priority. | P1 |
| ADM-9 | **Activity log:** every admin action (logins, failed logins, views, bans, removals, AI scans, replies, team changes) is recorded with admin, time and IP, and can't be edited from the site. | P0 |
| ADM-10 | Admins can't see view-once photos. | P0 |

### 6.16 Chat Net Premium for students

**Pricing:** ₹9 per month or ₹99 per year (`PLANS` in `server/src/premium.js`). **Payments:** not connected yet. Students request Premium (optionally with a payment reference such as a UPI transaction ID) and an admin approves it. A payment gateway (Razorpay recommended for UPI) is *Planned*.

| ID | Requirement | Free | Premium | Priority |
|---|---|---|---|---|
| PRM-1 | Premium page: perks, today's usage meters, plan choice, request with optional payment reference and note, request status (waiting / approved / rejected with reply), cancel request. | ✓ | ✓ | P0 |
| PRM-2 | Admin **Premium** page: waiting requests (approve with plan, reject with reason), Premium users (extend +30 days, remove), gift 7–365 days. Granting again extends from the current end date. All actions audit-logged; live pop-up for new requests; dashboard counts. | — | — | P0 |
| PRM-3 | Upgrade sheet appears whenever a free user hits a Premium feature or a daily limit (server answers 402 with `upgrade: true`). | ✓ | — | P0 |
| PRM-4 | ✨ badge shown next to Premium users' names; activation and expiry reach the user's app instantly. | — | ✓ | P1 |
| STU-1 | **Study Buddy** AI tutor: text or photo questions; modes Explain, Step by step, Just a hint, Quiz me; remembers the last 10 turns; answers in the student's language; failed AI calls aren't counted. | 5/day | 200/day | P0 |
| STU-2 | **Quizzes & flashcards** from pasted notes, a chat (last 150 messages), a photo, a PDF (≤12 MB) or a lecture note: 5–20 MCQs (4 options, explanation) + 0–25 flashcards; quiz and flip-card modes; best score saved; share into a chat; recipients can practise and save a copy. | 1/day | 30/day | P0 |
| STU-3 | **Homework & exam tracker**: title, type (homework, assignment, exam, project, other), subject, due date, reminder (1 h / 1 day before / morning of); overdue, upcoming (exam countdown) and done lists; reminders as an in-app pop-up + browser notification. | 10 open | unlimited | P1 |
| STU-4 | **Focus timer** (25/5 or 50/10 Pomodoro) and **streaks**: every finished focus round logs minutes; a streak day needs 25+ minutes; 7-day chart, best streak. | ✓ | ✓ | P1 |
| STU-5 | **Study rooms**: started from any chat (the invite appears there); up to 6 people on video (browser-to-browser); server-run shared Pomodoro controlled by the host; focus minutes credited to everyone present; host handover if the host leaves; closes when empty or ended. | join | host | P1 |
| STU-6 | **Lecture notes**: upload a recording (≤20 MB) → transcript + key points; make a quiz from it; audio not stored. | — | 30/day | P1 |
| STU-7 | **Voice note transcripts** from the message menu; saved on the message so everyone in the chat can read it free. | read | 30/day | P1 |
| STU-8 | **Documents**: PDF, Word, PowerPoint, Excel, OpenDocument, text, CSV, ZIP up to 25 MB, stored in 1 MB chunks; download only for people who can see a message with the file; programs refused; forwarding keeps access. | download | send | P1 |
| STU-9 | Voice notes up to 30 minutes. | 5 min | 30 min | P2 |
| STU-10 | Export a chat (up to 10,000 messages, with documents and transcripts listed) to a printable page → Save as PDF. | — | ✓ | P2 |
| STU-11 | Six glass themes (Peach, Aurora, Ocean, Forest, Sunset, Midnight). | — | ✓ | P2 |

**Known limits:** transcripts need a Gemini key; some recording formats may not be accepted by the AI (the student gets a clear error); documents count against the MongoDB storage quota; study rooms across networks need TURN.

---

## 7. Design and user experience

- **Familiar layout:** chat list on the left, chat on the right (computers); one screen at a time with a back button (phones).
- **Glassmorphism:** frosted, semi-transparent panels, bars, cards, menus and dialogs over soft moving coloured light; peach "my" bubbles and clear-glass "their" bubbles; glass dock navigation (New chat, Status, Calls, Help, Profile).
- **Palette:** deep purple / indigo with peach (#f0c38e) and coral accents; dark mode only.
- **Motion:** gentle bubble pop-in, floating 3D logo, animated background (reduced when the device asks for less motion).
- **Readability:** surfaces that can't be blurred (or browsers without blur) fall back to near-solid glass; phones use a lighter blur for speed.
- **Mobile:** safe-area aware, installable web app, large touch targets, long-press menus, works in iPhone Safari and Android Chrome.
- **Accessibility:** buttons have labels, keyboard shortcuts (Enter / Shift+Enter / Esc), focus outlines on inputs, sufficient contrast on glass. *(Full screen-reader audit: Planned.)*

---

## 8. Non-functional requirements

### 8.1 Security
- HTTPS everywhere (Render). Passwords, PINs and admin passwords are bcrypt-hashed; nothing secret is stored in the repository.
- Signed tokens for users (30 days) and admins (2 hours); sessions can be revoked.
- Captcha, per-IP login limits, OTP attempt and resend limits, PIN lockout, AI and admin-scan rate limits.
- Security headers: `X-Content-Type-Options`, `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy` (location only for the site itself), `no-store` on admin API, `X-Robots-Tag: noindex` on private paths.
- Every request checks that the user belongs to the chat or group they touch; blocked users are refused.
- AI prompts treat chat content as untrusted data (prompt-injection defence).

### 8.2 Privacy
- Users control last seen, read receipts, blocking, secret chats and view-once photos.
- Status updates delete themselves after 24 hours; OTP codes expire automatically; live-location coordinates are wiped when sharing ends; view-once photos are deleted after viewing.
- Admin access to chats is logged; admins can't see view-once photos.
- `robots.txt` keeps the API, uploads and sockets out of search engines and opts out of AI training crawlers.

### 8.3 Performance and reliability
- Message delivery to an online recipient: under 1 second.
- Chat list and a chat's recent messages load in under 2 seconds on a normal mobile connection.
- Images are resized on the device before upload.
- Clients reconnect automatically and reload missed messages.
- Files (photos, voice notes) live in MongoDB, so restarts and redeploys lose nothing.

### 8.4 Compatibility
- Latest two versions of Chrome, Edge, Firefox, Safari (iOS and macOS) and Samsung Internet.
- Calls need camera/microphone permission and HTTPS (or localhost).

### 8.5 Cost
- Runs entirely on free tiers. Known free-tier trade-offs: Render sleeps when idle (first load is slow and scheduled messages wait), Gmail SMTP is blocked on Render's free plan (use Brevo).

---

## 9. Technical overview

| Layer | Technology |
|---|---|
| Front end | React 18 + Vite 6, plain CSS, Socket.io client, WebRTC, SimpleWebAuthn (admin passkeys) |
| Back end | Node.js, Express 4, Socket.io 4, Mongoose 8, JSON Web Tokens, bcryptjs, multer |
| Database | MongoDB Atlas |
| AI | Google Gemini (`gemini-2.5-flash`) or Anthropic Claude (`claude-haiku-5-5`), chosen by which key is set; `AI_MODEL` overrides |
| Email | Brevo HTTPS API (or Gmail SMTP for local use) |
| Calls | Browser-to-browser WebRTC; optional TURN (Metered / Cloudflare) |
| Hosting | One Render web service serves the API, sockets and the built React app; auto-deploys from `main` |

### 9.1 Data model (MongoDB collections)

| Collection | Holds |
|---|---|
| `User` | Profile, password hash, privacy, blocked list, ban/mute, mood, focus, secret-chat PIN hash and locked chats, token version |
| `Message` | 1-on-1 (`to`) or group (`group`) messages; types: text, image, gif, sticker, audio, call, system, poll, todo, expense, location; reactions, reply, edits, deletes, stars, view-once and tool data |
| `Group` | Name, about, photo, members, admins, only-admins-send |
| `Status` | 24-hour status posts and viewers (auto-deleted) |
| `Photo`, `VoiceNote` | Uploaded files (private flag for view-once) |
| `ScheduledMessage` | Pending / sent / failed scheduled messages |
| `Otp` | Email codes (auto-deleted on expiry) |
| `Report`, `Flag` | User reports and automatic safety flags (with saved AI review) |
| `Ticket` | Support conversations (users and guests) |
| `Admin`, `AdminPasskey`, `AuditLog`, `Activity` | Admin accounts, passkeys, activity log, online-time tracking |

### 9.2 API surface (summary)

| Prefix | Purpose |
|---|---|
| `/api/auth` | captcha, register (+ verify), resend code, forgot (+ verify), login, Google, me |
| `/api/users` | search, update me, view a user |
| `/api/account` | profile photo, privacy, block/unblock, password, log out others |
| `/api/messages` | conversations, starred, calls, chat history, image, voice, open view-once |
| `/api/groups` | create, view, update, photo, members, admins, leave |
| `/api/status` | list, post, view, viewers, delete |
| `/api/ai` | suggest, smart-replies, languages, translate, summary |
| `/api/scheduled` | list, create, edit, cancel, send now |
| `/api/tools` | poll, vote, to-do, toggle, add, expense, settle, balances, location start / active / stop |
| `/api/vibe` | mood, focus |
| `/api/secret` | PIN, unlock, lock / unlock a chat |
| `/api/support` | tickets, replies, reports, guest concerns |
| `/api/media`, `/api/gifs`, `/api/ice` | photo & voice files, GIF search, call servers |
| `/api/admin/auth`, `/api/admin` | admin login, passkeys and all admin tools |
| `/api/health` | uptime check |

**Socket events:** `message:send`, `message:react`, `message:edit`, `message:delete`, `message:star`, `messages:read`, `typing`, `presence:state`, `call:invite`, `call:answer`, `call:reject`, `call:end`, `location:update`, `location:stop` (plus server events such as `message:new`, `message:patch`, `scheduled:sent`, `scheduled:failed`, `user:mood`, `user:focus`).

### 9.3 Configuration
All secrets are environment variables on Render (never in the repo): `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL`, `BREVO_API_KEY`, `MAIL_FROM`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` (first login only), and optional `GEMINI_API_KEY` / `ANTHROPIC_API_KEY`, `GOOGLE_CLIENT_ID`, `GIPHY_API_KEY`, TURN keys. See `server/.env.example`.

---

## 10. Success metrics

| Metric | Target (first 3 months) |
|---|---|
| Weekly active users | Grow week over week |
| Messages per active user per day | ≥ 20 |
| Day-7 retention of new sign-ups | ≥ 40% |
| Call success rate (connected / attempted, excluding declines) | ≥ 90% |
| Share of chats using a smart feature (AI, poll, to-do, expense, schedule) weekly | ≥ 25% |
| Free → Premium conversion (requests approved / weekly active users) | ≥ 3% |
| Premium users with a 7-day study streak | ≥ 30% |
| Median time to first moderator action on a high-risk flag | < 12 hours |
| Support tickets answered within 24 hours | ≥ 90% |
| Uptime of `/api/health` | ≥ 99% (needs a paid plan or uptime pinger) |

Most of these can be read from the admin dashboard (users, messages, online hours, flags, tickets); the rest need simple event counts *(Planned)*.

---

## 11. Testing and release

- **Automated server tests** (fake database, real HTTP and sockets): admin (71 checks), accounts (29), core features (61), new features (124), Premium & study (89), OTP flow, admin passkey login (13).
- **Browser tests** (Playwright, Chromium): sign-in, catch-up banner, reply ideas, attach menu, polls, to-dos, expenses, live location, scheduling, secret chats, mood and focus (20 checks); Premium walkthrough with a free and a Premium user and an admin — Study Buddy, quizzes, upgrade sheet, request → approval, themes, tracker, timer, lecture notes, documents, transcripts, a 2-person video study room, export (25 checks); plus screenshots of every screen.
- **Release:** push to `main` → Render builds the client and restarts the server automatically.
- **Before each release:** run the test suites, build the client, check `git status` so no secrets or stray files are committed.

---

## 12. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| Free Render plan sleeps | Slow first load; late scheduled messages | Uptime pinger on `/api/health`, or paid plan |
| Calls fail between networks | Poor call experience | Configure a TURN server |
| AI cost or outage | Smart features degrade | Built-in fallbacks; per-user rate limits; free Gemini tier |
| AI misjudges a chat | Unfair moderation | AI only suggests; a human decides; evidence links to real messages; everything logged |
| Abuse / scams on the platform | User harm, reputation | Automatic flags, reports, AI review, ban / mute, admin audit trail |
| Screenshots of view-once photos | Privacy expectation gap | Clear "best effort" wording; no forwarding; deletion after view |
| Leaked secret key | Account or data exposure | Secrets only in Render env; rotate keys; `JWT_SECRET` change logs everyone out |
| No end-to-end encryption | Server can read messages | State it clearly in Privacy; *Planned* research |

---

## 13. Roadmap (*Planned*)

1. **Online payments** for Premium (Razorpay: UPI, UPI AutoPay, cards) with automatic renewal and receipts.
2. **Push notifications** when the tab is closed (Web Push).
3. **Group voice and video calls** (study rooms already cover up to 6 people).
4. **Cloud file storage** for documents (S3 / R2) so the database stays small.
4. **Message export / backup** for users.
5. **End-to-end encryption** for 1-on-1 chats (research).
6. **Multi-language interface** (Hindi, Telugu, Tamil…).
7. **Accessibility audit** with screen readers.
8. **Usage analytics** for the success metrics above (privacy-friendly, no message content).
9. **Paid hosting** to remove sleep delays.

---

## 14. Open questions

- Should focus mode also hold notifications for allowed people during set hours (a schedule), not only for a duration?
- Should expenses support unequal splits and currencies other than ₹?
- Should moderators be able to warn a user with an in-app message (not only mute or ban)?
- What is the data-retention period for messages of deleted accounts and closed tickets?
