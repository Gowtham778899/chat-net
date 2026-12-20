# Chat Net 💬📞🎥

A real-time **1-on-1 messaging web app** with **voice and video calls**, in the style of WhatsApp Web.

**Stack:** React (Vite) · Node.js + Express · Socket.io · WebRTC · MongoDB (Mongoose) · JWT auth

📄 **Product requirements (PRD):** [docs/PRD.md](docs/PRD.md)

## Features

- **Login and sign-up** with a username and password (passwords hashed with bcrypt, JWT sessions)
- **Email OTP**: a 6-digit code verifies your email when you sign up, and lets you reset a forgotten password
- **Captcha** on log in, sign up and password reset
- **Admin site** at `/admin`: dashboard, users (ban / mute / log out / delete), read chats, message search, automatic safety flags with live pop-ups, reports, support tickets, online hours, activity log, admin team with roles
- **Report a user** and **Help & support** inside the app
- **Continue with Google** sign-in (uses your Google name and photo)
- **1-on-1 chats** with a chat list, last message preview, unread badges and search
- **Real-time messages** over Socket.io
- **Message ticks:** 🕓 sending → ✓ sent → ✓✓ delivered → <span style="color:#0ea5e9">✓✓</span> read
- **Typing…** indicator, **online** status and **last seen**
- **Photo sharing** with a full-screen viewer
- **Emoji picker**, **GIFs** (GIPHY search) and Chat Net's own **animated stickers**; emoji-only messages show big
- **Accurate online / last seen**: online only while the app is open on screen
- **3D animated network globe** on the login, welcome, call screens and chat list
- **Voice calls** and **video calls** (WebRTC, peer-to-peer) with ringing, accept/decline, mute, camera on/off and a call timer
- **Voice messages**: tap the mic, record, send. Playback with a waveform and 1×/1.5×/2× speed (stored in MongoDB, so they survive restarts)
- **AI message helper** (✨ button, bottom-right of a chat): flirty lines, polite requests, reply ideas, apologies, wishes and formal messages, for a boy or a girl. Tap *Use* to put a line in the typing box or ➤ to send it
- **Call history** in the chat (completed, missed, declined, with duration)
- Works on **desktop and phones** (responsive layout)

---

## 1. Run it on your laptop

### You need
- **Node.js 18+** → https://nodejs.org
- **MongoDB**, either:
  - installed locally (https://www.mongodb.com/try/download/community), **or**
  - a free cloud database on **MongoDB Atlas** (https://www.mongodb.com/atlas). Create a free cluster and copy its connection string.

### Steps

```bash
# 1. Install everything
cd chat-net
npm run install-all

# 2. Create the server settings file
cd server
cp .env.example .env        # on Windows: copy .env.example .env
#    → open server/.env and set MONGO_URI and JWT_SECRET

# 3. Start the backend (terminal 1)
npm run dev                 # → http://localhost:3001

# 4. Start the frontend (terminal 2)
cd ../client
npm run dev                 # → http://localhost:5173
```

Open **http://localhost:5173**, create an account, then open a **second browser** (or an Incognito window) and create a second account. Start a new chat and try messaging and calling each other.

> 💡 Two normal tabs of the same browser share one login. Use Incognito or a different browser for the second user.

---

## 2. Put it online (Render + MongoDB Atlas, free)

The server also serves the built React app, so the whole project deploys as **one web service**.

1. Push the `chat-net` folder to a GitHub repo.
2. Create a free MongoDB Atlas cluster. Under **Network Access**, allow `0.0.0.0/0`. Copy the connection string.
3. On https://render.com choose **New → Blueprint**, pick your repo (it reads `render.yaml`), and paste your `MONGO_URI` when asked.
   *Or* choose **New → Web Service** with:
   - Build command: `npm run build`
   - Start command: `npm start`
   - Environment variables: `MONGO_URI`, `JWT_SECRET` (any long random text)
4. Open your `https://….onrender.com` link. Calls work there because Render uses HTTPS.

> ⚠️ Render's free plan doesn't keep uploaded photos after a restart. For permanent photo storage, move uploads to Cloudinary or S3.

---

## 3. AI message helper (optional key)

It works without any setup using built-in message ideas. For AI suggestions that read your conversation, add **one** key to `server/.env` and to Render → Environment:

```
GEMINI_API_KEY=...        # free: https://aistudio.google.com/apikey
# or
ANTHROPIC_API_KEY=...     # https://console.anthropic.com
```

## 4. Google sign-in

1. Open https://console.cloud.google.com/apis/credentials (make a project if asked).
2. **OAuth consent screen**: choose *External*, fill in the app name and your email, save. Under *Audience*, click **Publish app** so anyone can sign in.
3. **Credentials → Create credentials → OAuth client ID → Web application**.
4. Under **Authorized JavaScript origins** add:
   - `https://chat-net.onrender.com`
   - `http://localhost:5173`
   - `http://localhost`
5. Copy the **Client ID** (ends in `.apps.googleusercontent.com`) and add it to `server/.env` and Render → Environment:
   ```
   GOOGLE_CLIENT_ID=1234567890-abc.apps.googleusercontent.com
   ```
No client secret is needed. The "Continue with Google" button appears once the ID is set.

## 5. Email OTP codes (sign up + forgot password)

Render's **free** plan blocks normal email sending (SMTP), so the live site uses **Brevo**, a free email service that sends over HTTPS (300 emails a day).

1. Sign up at https://app.brevo.com (free).
2. **Senders, domains & dedicated IPs → Senders → Add a sender**: enter your Gmail address and click the link Brevo emails you.
3. **SMTP & API → API keys → Generate a new API key**. Copy it (starts with `xkeysib-`).
4. On Render → Environment add:
   ```
   BREVO_API_KEY=xkeysib-...
   MAIL_FROM=yourname@gmail.com
   ```
On your laptop you can use the same two lines in `server/.env`, or a Gmail app password instead (`SMTP_USER` + `SMTP_PASS`, from https://myaccount.google.com/apppasswords).

Until one of these is set, sign up works without a code and "Forgot password?" is hidden.

## 6. Admin site (`/admin`)

1. On Render → Environment add:
   ```
   ADMIN_EMAIL=you@gmail.com
   ADMIN_PASSWORD=Something#Strong2026     (10+ chars, letter, number, symbol)
   ```
   When the server starts with no admins, it creates you as the **owner**. After your first login, delete `ADMIN_PASSWORD` from Render (it's never used again).
2. Open **https://chat-net.onrender.com/admin** → email + password + captcha → 6-digit code sent to your email.
3. In **Admin team** you can add **moderators** (review users, chats, flags, reports, tickets) and **admins** (also delete accounts). They get a temporary password and must change it.

**Security:** captcha + email code on every login; 5 wrong passwords lock the account for 15 minutes; sessions last 2 hours, end when the tab closes and after 30 minutes idle; disabling an admin or changing a password logs them out everywhere; every action — including reading a chat or searching messages — is written to the activity log with the admin's email and IP.

**Safety flags** are automatic warnings (terrorism, violence, scams, abuse, adult content, spam). They pop up live on the admin site; a person decides what to do. The only automatic action is a 10-minute mute for someone flooding messages.

## 7. Important notes about calls

- **Browsers only allow the microphone and camera on `https://` or `localhost`.** If you open the app from another device on your Wi-Fi (`http://192.168.x.x:5173`), calls won't start. Use the deployed HTTPS link to test between a phone and a laptop.
- Calls first try to connect the two browsers **directly** (free STUN servers). On mobile data and many Wi-Fi networks that is blocked, and the call would stay on "Connecting…". A **TURN server** relays the call in that case. Set one up for free:
  1. Sign up at https://www.metered.ca/tools/openrelay/ and create an app. Its name is the part before `.metered.live`.
  2. In the dashboard: **TURN Server → Add Credential**, then copy that credential's **API key**.
  3. Add to `server/.env` **and** to Render → Environment, then redeploy:
     ```
     METERED_APP=yourappname
     METERED_API_KEY=the-api-key
     ```
  (Cloudflare Realtime TURN works too: set `CF_TURN_KEY_ID` and `CF_TURN_API_TOKEN` instead. See `server/src/routes/ice.js`.)
- If a call still can't connect after 30 seconds, both people see "Could not connect" instead of waiting forever.
- If no one answers, a call rings for 45 seconds, then it's logged as a **missed call**.

---

## GIFs (optional, free)

GIF search uses GIPHY. Without a key, everything else works and the GIF tab says it isn't set up.

1. Sign up at https://developers.giphy.com → **Create an App** → choose **API** → copy the **API key**.
2. Add it to `server/.env`:
   ```
   GIPHY_API_KEY=your-key-here
   ```
3. On Render: **Environment** → **Add variable** → `GIPHY_API_KEY` → **Save, rebuild, and deploy**.

---

## Project structure

```
chat-net/
├── server/                 Node + Express + Socket.io
│   └── src/
│       ├── index.js        app setup, serves client/dist in production
│       ├── socket.js       real-time chat, ticks, typing, presence, call signaling
│       ├── presence.js     who is online
│       ├── models/         User, Message (Mongoose)
│       ├── routes/         auth, users, messages (+ photo upload)
│       └── middleware/     JWT auth
├── client/                 React + Vite
│   ├── index.html          the chat app page
│   ├── admin.html          the admin panel page (served at /admin)
│   └── src/
│       ├── main.jsx        chat app entry
│       ├── components/     AuthPage, ChatApp, Sidebar, ChatWindow, CallScreen…
│       ├── hooks/          useCall.js (WebRTC calls), useVoiceRecorder.js
│       ├── styles/         chat app styles, one file per area (start at index.css)
│       ├── admin/          admin panel (main.jsx, pages, its own styles)
│       └── api.js, utils.js
├── DESIGN.md               design rules + where every style lives
├── render.yaml             one-click deploy config
└── package.json            install/build/start scripts
```

## How a call works

1. The caller's browser takes the mic (and camera), creates a WebRTC **offer** and sends it through Socket.io (`call:invite`).
2. The other person sees the incoming call screen. On **Accept**, their browser creates an **answer** (`call:answer`).
3. The two browsers then connect **directly to each other**. Audio and video don't pass through the server.
4. When either side hangs up (`call:end`), the server saves a call log message in the chat.

## Socket events

| Event | Direction | Purpose |
|---|---|---|
| `message:send` | client → server | send a text message (with ack) |
| `message:new` | server → client | new message (text / image / call log) |
| `messages:read` | both | mark a chat as read / blue ticks for the sender |
| `messages:delivered` | server → client | the other person came online, so show 2 grey ticks |
| `typing` | both | typing indicator |
| `presence` | server → client | online / last seen |
| `call:invite`, `call:incoming`, `call:answer`, `call:answered`, `call:reject`, `call:end`, `call:ended` | both | call signaling |

## Ideas to add next
Group chats · voice notes · status/stories · emoji picker · message delete/reply · profile photos · push notifications

## Profile, privacy & Face ID

Open **Profile** (dock) to find:

- **Profile photo**: tap 📷 to upload, drag/zoom to crop, or remove it. Photos are stored in MongoDB (max 2 MB).
- **Privacy**: hide your online status / last seen, and turn blue ticks (read receipts) off.
- **Blocked contacts**: block from a chat's **⋮** menu. Blocked people can't message or call you, and they aren't told.
- **Security**: change or set your password and log out of all other devices.

**Face ID is for the admin panel only.** Admins add it in `/admin` → My account, then tap **Log in with Face ID** on the admin login page (no password or email code needed). Passkeys only work on the site where they were created (e.g. `chat-net.onrender.com`). An owner can reset an admin's Face ID from Admin team if a phone is lost.

## Groups, Status, and message actions

**Message actions:** long-press a message on a phone, or right-click / hover ▾ on a computer:
- **React** with 👍 ❤️ 😂 😮 😢 🙏 (tap **+** for more). One reaction per person; tap the same one again to remove it.
- **Reply** quotes the message. Tap a quote to jump to the original.
- **Copy**, **Forward** (to up to 5 chats, marked "Forwarded"), **Star**.
- **Edit** your own text messages for 15 minutes (shows "edited").
- **Delete for me**, or **delete for everyone** within 2 days. The text is wiped from the database.
- **Search in chat:** ⋮ → Search, then use ↑/↓ to move between matches.
- **Starred messages:** Profile → Starred messages.

**Groups:** New chat → New group → pick people → give it a name.
- Group admins can rename it, change its photo and description, add or remove people, make admins, and set "Only admins can send messages".
- Anyone can exit a group.
- The admin site has a **Groups** page and can read and moderate group chats. Viewing is logged.

**Status:** use the Status tab in the dock.
- Post text on a colour, or a photo with a caption. It disappears after 24 hours (MongoDB TTL).
- Tap to view: left/right moves between statuses, holding pauses.
- On your own status you can see "Viewed by". People with blue ticks turned off don't appear there.
- People you've chatted with, or share a group with, can see your status. Blocked people can't.

## Camera

- Tap 📷 in a chat to take a photo with the front or back camera, add a caption, and send it. The 🖼️ button picks from the gallery instead.
- The camera is also in Status (📷) and in Profile → photo → Take photo.
- Chat photos are now stored in MongoDB and resized to 1600 px, so they survive Render restarts. Photos sent before this change were saved on Render's disk and may already be gone.
- The camera needs HTTPS. Render provides it, and so does localhost.

## Smart & unique features

| Feature | Where | Notes |
|---|---|---|
| **Smart replies** (polite / casual / funny) | Tap a message → ✨ Reply ideas, or the chip above the typing box | Works without a key using built-in lines |
| **Translate** a message (21 languages) | Tap a message → 🌐 Translate | Needs an AI key |
| **Catch me up** (5-line summary) | Chat ⋮ menu, or the banner when you open a chat with 10+ unread | Basic summary without a key |
| **Scheduled messages** | ⏰ next to the typing box, or 📎 → Schedule message. Manage in the chat ⋮ menu | See the sleep note below |
| **View once / 5 s / 10 s photos** | Choose when sending a photo or from the camera | Deleted from the database once opened |
| **Focus mode** | Profile → Focus mode | Auto-reply once per sender, calls show as missed, groups muted |
| **Polls, to-do lists, expense splitter** | 📎 menu (groups and 1-on-1) | Chat ⋮ → *Who owes whom* adds it all up |
| **Mood & vibe + now playing** | Profile → Mood & vibe | Shows under the name in the chat header |
| **Live location** (15 min / 1 h / 8 h) | 📎 → Live location | Stops by itself; coordinates are wiped when it ends |
| **Secret chats** (PIN lock) | Profile → Secret chats, then chat ⋮ → Lock chat | Hides the preview; PIN needed to open (5 wrong tries = 5 min lock) |
| **Admin AI review** | Admin → Flags, Reports, and any chat/group viewer → 🤖 AI review | Advice only: a person decides. Every scan is logged |

### Things to know
- **AI features** use `GEMINI_API_KEY` (free) or `ANTHROPIC_API_KEY` (see section 3). Without a key: smart replies and summaries use basic built-in versions, translation says it needs a key, and the admin review falls back to keyword rules.
- **Scheduled messages on Render's free plan:** the server sleeps when nobody is using it. A message that was due while it slept is sent as soon as it wakes. For on-time delivery, ping `/api/health` every 5–10 minutes with a free uptime monitor.
- **View-once photos:** a website cannot truly block screenshots. Chat Net hides the picture when the window loses focus or PrintScreen is pressed, and never lets the photo be forwarded, but someone could still photograph the screen.
- **Live location** only updates while Chat Net is open on the sharer's device (browsers pause location in the background).
- **Secret chats** are a PIN lock and a server-side guard, not end-to-end encryption.
- **Privacy from admins:** admins can't see view-once photos; they see only that one was sent.

## Chat Net Premium (students) — ₹9/month or ₹99/year

Free users keep everything above. Premium adds student tools. **Online payments aren't connected yet:** students tap **Profile → Chat Net Premium → Request** (they can add a UPI/payment reference), and an admin approves it on **Admin → ✨ Premium**. Admins can also gift Premium or remove it; every decision is in the activity log.

| Feature | Free | Premium |
|---|---|---|
| 🤖 **Study Buddy**: AI tutor for doubts, photo of a question, explain / step-by-step / hint / quiz-me | 5 a day | 200 a day |
| 🧠 **Quizzes & flashcards** from notes, a chat, a photo, a PDF or lecture notes; share them in chats | 1 a day | 30 a day |
| 🎙️ **Lecture notes**: upload a recording → full text + key points → make a quiz | — | ✓ |
| 📝 **Voice note transcripts** (once made, everyone in the chat can read it) | read only | ✓ |
| 🎥 **Study rooms**: group video (up to 6) with a shared Pomodoro timer; time counts for everyone's streak | join | host |
| 📅 **Homework & exam tracker** with reminders and exam countdowns | 10 open tasks | unlimited |
| ⏱️ **Focus timer + study streaks** (25+ minutes a day) | ✓ | ✓ |
| 📄 **Send documents** (PDF, Word, PPT, Excel, ZIP…) | download only | up to 25 MB |
| 🎤 Voice notes | 5 min | 30 min |
| 🖨️ Export a chat to PDF | — | ✓ |
| 🎨 Glass themes (6) + ✨ badge | — | ✓ |

The **Study** tab in the dock (where Help used to be; Help & support is now in Profile) opens all of this.

Notes:
- AI study tools need `GEMINI_API_KEY` (free). Transcripts and lecture notes need Gemini specifically (Claude can't listen to audio). Without a key the tracker, timer, study rooms and documents still work.
- Lecture recordings must be under 20 MB (MP3/M4A recommended). The audio isn't stored, only the text.
- Documents are stored in MongoDB in 1 MB pieces. MongoDB Atlas's free tier holds 512 MB in total, so watch the size if many documents are shared (Admin → Dashboard), or move to a paid tier / cloud storage later.
- Study rooms connect browsers directly. Across different networks they need the TURN server from section 7, like calls.
- Reminders pop up while Chat Net is open (and as a browser notification if allowed).
