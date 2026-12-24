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

**Code page (for your developers).** Owners, and admins you tick **Code** for in **Admin team**, can edit the project in the admin panel without any GitHub access. **Send for review** saves their changes on a separate branch and opens a pull request. In **Code reviews** you see the changes side by side and the automatic **Build check** (`.github/workflows/check.yml`), then **Merge and deploy** (owners only) or **Reject** with a note. Secret files (`.env`, keys) can't be opened, and `.github/` files can't be changed. To try a change before merging, open the review and click **▶ Preview**: the website with that change opens in a new tab on the Render address (`/__preview/pr-N/`, never on chatnet.co.in, website files only, real data, so use a test account). **Open in StackBlitz** gives a full editor and terminal in the developer's own browser. Setup: create a GitHub fine-grained token for this repo only, with **Contents** and **Pull requests** set to read and write and **Actions** read-only (for previews), and add it on Render as `GITHUB_TOKEN`. Optional: `GITHUB_REPO` (default `Gowtham778899/chat-net`) and `GITHUB_BRANCH` (default `main`). Merge stays locked until the build check passes. The review page also flags risky lines (reading secrets, contacting outside websites, running commands, package changes, login/email/admin code); for high-risk changes you must tick "I've checked the flagged lines" before merging, because merged code runs on your server with all its secrets.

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

## Meet (Zoom-style meetings)

The **Meet** tab in the dock starts, joins and schedules video meetings. You can also start one from any chat (📎 → **Meeting**), which posts a meeting card there.

| What | How it works |
|---|---|
| 📹 Instant and scheduled meetings | Meet → New meeting / Schedule. Each meeting has a code like `abc-defg-hij` and a link `chatnet.co.in/meet/abc-defg-hij?pwd=123456`. Invitees get a pop-up 5 minutes before. |
| 📧 Email invites | Host or co-host types email addresses (Invite in the meeting, Email invite in the Meet tab, or when scheduling). Everyone gets the meeting ID, passcode and a join link. People with a Chat Net account are greeted by name (and skip the passcode); others get a hello plus the steps to sign up and join. Up to 20 at a time, 100 a day. Needs Brevo email set up. |
| 🔑 Passcode and 🚪 waiting room | On by default. The host or a co-host admits people one by one or all at once. |
| 🎛️ Host controls | Mute one or all, ask to unmute, stop someone's video or screen share, remove (they can't rejoin), make co-host, lock the meeting, choose who can share and chat, end for all. |
| 🖥️ Screen share | One person at a time (computers only). |
| 💬 Chat | To everyone or privately to one person. |
| ✋ Raise hand, 🎉 reactions | Raised hands go to the top of the People list. |
| 🧩 Gallery / speaker view, pin | Speaker view follows whoever is talking. |
| 📊 Polls | Host launches, everyone votes, host shares the results. |
| ✏️ Whiteboard | Everyone in the room can draw; save it as a picture. |
| 🚪 Breakout rooms | Up to 10 rooms, assigned automatically or by hand; the host can visit rooms and send a message to all. |
| 💬 Live captions | Host turns them on; each person's Chrome/Edge turns their own speech into text. |
| ⏺️ Recording | Host or co-host records on their own computer (saved as a .webm file). Everyone sees a REC sign. |
| 🌫️ Blur background | Uses Google's MediaPipe, downloaded the first time someone turns it on. |

Notes:
- Up to **12 people** per meeting. Video goes browser-to-browser (everyone connects to everyone), so big groups use a lot of upload; 6–8 people with cameras on works best.
- Across different networks meetings need the TURN server from section 7, like calls.
- A meeting stays open (people can rejoin with the same link) until the host ends or cancels it.
- The live room (chat, polls, whiteboard, breakout rooms) lives in the server's memory and is gone when the meeting ends or the server restarts. The meeting itself (code, time, passcode) is saved.
- Code: `server/src/meet.js` (live rooms), `server/src/routes/meet.js` (create / list), `client/src/components/MeetPanel.jsx` and `client/src/components/meet/`.

Also free for everyone: **documents** up to 25 MB, **voice notes** up to 30 minutes, **voice-note transcripts** (20 a day per person, needs `GEMINI_API_KEY`) and **Export chat to PDF**.

## Chat extras

| Feature | Where | Notes |
|---|---|---|
| **Pin, mute, archive** | Long-press / right-click a chat, or chat ⋮ menu | Up to 3 pinned chats. Mute for 8 hours, a week or always (no sound or pop-up; @mentions still get through). Archived chats live under **Archived** at the top of the list. |
| **New-message alerts** | Automatic | A soft sound when a message arrives in a chat that isn't open, and a browser pop-up when Chat Net is in the background (after **Turn on** in the chat list banner). |
| **@mentions** | Type `@` in a group | Suggests members; `@everyone` for group admins. Mentioned people get an alert even if they muted the group, and an **@** badge in the list. |
| **Group calls** | 📹 / 📞 in a group's header | Starts a meeting for the group (no waiting room), posts a Join card and rings the members. Tapping again while a call is going joins it. |
| **Disappearing messages** | Chat ⋮ → Disappearing messages | Off / 24 hours / 7 days / 90 days. Either person in a private chat, admins in a group. New messages (and their photos, voice notes and files) are deleted after the time; a sweeper runs every minute. |
| **Wallpapers** | Chat ⋮ → Wallpaper | Colours, gradients, doodles or your own photo, for one chat or all chats. Only you see it; it dims in dark mode. |
| **Listen together** | Chat ⋮ → Listen together | A shared YouTube player for the chat: anyone can add songs (a queue), play, pause, seek and skip for everyone who joined. Paste YouTube links; set `YOUTUBE_API_KEY` (free, YouTube Data API v3) to search by song name. |
| **QR codes** | Profile → My QR code / Link a device | Your code opens `chatnet.co.in/u/<username>` (a chat with you). **Log in with a QR code** on the login page signs a computer in after you approve it on your phone; codes last 2 minutes, work once, and you get an email after each QR login. |

Code: `server/src/routes/chats.js` (prefs, timer, music search), `disappear.js`, `mentions.js`, `music.js`, `routes/qrLogin.js`, `routes/meet.js` (`/group-call`); client `components/ChatSettings.jsx`, `ListenTogether.jsx`, `QrCode.jsx`, `wallpapers.js`, `styles/extras.css`.

## Chat Net Bots (`/bots`)

Like Telegram's BotFather, as a website. Any logged-in user opens **chatnet.co.in/bots** (or Profile → Make a bot), picks a name and a username ending in `bot`, and chooses a type:

- **No-code**: welcome message, `/commands` with replies and buttons (tap to send text, or open a link), keyword replies, a fallback.
- **AI**: write a personality; commands and keywords answer first, the rest goes to the AI (`askAI`, Gemini or Anthropic). Capped at `BOT_AI_DAILY` AI replies per bot per day (default 200).
- **Developer**: a secret token for the Bot API at `/api/bot/<TOKEN>/<method>`: `getMe`, `getUpdates` (long polling), `sendMessage` (text, reply, buttons), `setWebhook` / `deleteWebhook` / `getWebhookInfo`. Webhooks must be public `https` addresses and get the header `X-ChatNet-Bot-Secret`.

People find bots in search (BOT badge), tap **Start**, and chat. Bots can be added to groups; there they only see `/commands`, `@mentions` and replies to them. Bots can't be called, can't message anyone first, don't answer other bots, and are rate limited. Admins see every bot on the admin **Bots** page and can switch one off (it stops answering and its token stops working) or delete it. New human usernames can't end in `bot`.

Code: `server/src/bots/engine.js` (answers), `routes/bots.js` (console API), `routes/botApi.js` (Bot API), `models/Bot.js`; site `client/bots.html` + `client/src/bots/`.

## Mobile app

Chat Net is an installable web app (PWA): `client/public/manifest.webmanifest`, icons, and a service worker `client/public/sw.js` (never caches `/api`, sockets or `/admin`).

- **Android / Chrome / Edge:** Profile → **Install the app** (or browser menu → Install app).
- **iPhone / iPad:** Safari → Share → **Add to Home Screen** (Profile → Install the app shows the steps).
- **APK (Android app):** GitHub builds it automatically from `android/` with `.github/workflows/android-apk.yml` (a Trusted Web Activity: the site runs full screen in the phone's Chrome engine, as fast as Chrome). Open the repo on GitHub → **Actions** → **Android APK** → latest run → download **ChatNet-apk**, unzip, and install `ChatNet-N.apk` (allow "install unknown apps"). Run it by hand with **Run workflow**. Signing uses the repo secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`; the matching fingerprint is built into `/.well-known/assetlinks.json` (`server/src/index.js`), so the app opens with no browser bar. Keep the keystore file safe: every update must be signed with it.
- **Play Store:** upload an `.aab` instead (change `assembleRelease` to `bundleRelease` in the workflow) and add Play's app-signing fingerprint to `TWA_SHA256` on Render.
