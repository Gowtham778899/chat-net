require('dotenv').config();

// Some internet providers' DNS can't look up MongoDB Atlas "mongodb+srv" addresses
// (error: querySrv EBADRESP). Try Google + Cloudflare DNS first, then the computer's own DNS.
const dns = require('dns');
dns.setServers([...new Set(['8.8.8.8', '1.1.1.1', ...dns.getServers()])]);

const path = require('path');
const fs = require('fs');
const http = require('http');
const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const { Server } = require('socket.io');

const authRoutes = require('./routes/auth');
const userRoutes = require('./routes/users');
const messageRoutes = require('./routes/messages');
const gifRoutes = require('./routes/gifs');
const iceRoutes = require('./routes/ice');
const aiRoutes = require('./routes/ai');
const mediaRoutes = require('./routes/media');
const supportRoutes = require('./routes/support');
const accountRoutes = require('./routes/account');
const groupRoutes = require('./routes/groups');
const statusRoutes = require('./routes/status');
const toolsRoutes = require('./routes/tools');
const scheduledRoutes = require('./routes/scheduled');
const secretRoutes = require('./routes/secret');
const vibeRoutes = require('./routes/vibe');
const scheduler = require('./scheduler');
const adminLogin = require('./admin/loginRoutes');
const adminRoutes = require('./admin/routes');
const adminMeetings = require('./admin/meetings');
const setupAdminSocket = require('./admin/socket');
const { requireAuth } = require('./middleware/auth');
const setupSocket = require('./socket');

const PORT = process.env.PORT || 3001;
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/chatnet';
const CLIENT_URLS = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((s) => s.trim());

if (!process.env.JWT_SECRET) {
  console.warn('⚠️  JWT_SECRET is not set. Using an insecure default — set it in .env before deploying.');
}

const app = express();
const server = http.createServer(app);
// pingInterval/pingTimeout: notice closed phones/laptops within ~20 seconds
const io = new Server(server, { cors: { origin: CLIENT_URLS }, pingInterval: 10000, pingTimeout: 10000 });
app.set('io', io);

// One failing request must never take the whole server down (Node stops on unhandled errors)
process.on('unhandledRejection', (err) => console.error('Unhandled error:', err?.stack || err));

app.set('trust proxy', 1); // Render sits in front: use the real visitor IP
app.disable('x-powered-by');
app.use((req, res, next) => {
  // Basic security headers
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'geolocation=(self)', // live location needs it for our own pages
  });
  if (req.path.startsWith('/api/admin')) res.set('Cache-Control', 'no-store');
  // Keep private pages out of search engines (the admin site isn't listed in robots.txt so it stays hidden)
  if (/^\/(admin|api|uploads|socket\.io)(\/|$)/.test(req.path)) res.set('X-Robots-Tag', 'noindex, nofollow');
  next();
});
app.use(cors({ origin: CLIENT_URLS }));
// The admin Code page sends whole files for review, so it gets a bigger limit.
const jsonSmall = express.json({ limit: '1mb' });
const jsonCode = express.json({ limit: '6mb' });
app.use((req, res, next) => (req.path === '/api/admin/code/submit' ? jsonCode : jsonSmall)(req, res, next));

app.get('/api/health', (req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes);
app.use('/api/users', requireAuth, userRoutes);
app.use('/api/messages', requireAuth, require('./routes/messageExtras')); // transcripts + export chat
app.use('/api/messages', requireAuth, messageRoutes);
app.use('/api/gifs', requireAuth, gifRoutes);
app.use('/api/ice', requireAuth, iceRoutes);
app.use('/api/ai', requireAuth, aiRoutes);
app.use('/api/media', mediaRoutes);
app.use('/api/account', requireAuth, accountRoutes);
app.use('/api/groups', requireAuth, groupRoutes);
app.use('/api/status', requireAuth, statusRoutes);
app.use('/api/tools', requireAuth, toolsRoutes);
app.use('/api/scheduled', requireAuth, scheduledRoutes);
app.use('/api/secret', requireAuth, secretRoutes);
app.use('/api/meet', requireAuth, require('./routes/meet'));             // Zoom-style meetings
app.use('/api/vibe', requireAuth, vibeRoutes);
app.use('/api/bots', requireAuth, require('./routes/bots'));   // Chat Net Bots console (/bots)
app.use('/api/chats', requireAuth, require('./routes/chats')); // pin / mute / archive / wallpaper / disappearing / music search
app.use('/api/qr-login', require('./routes/qrLogin'));         // log in on a computer by scanning a QR code
app.use('/api/bot', require('./routes/botApi'));                  // Bot API for programmers (token in the address)
app.use('/api/support/public', supportRoutes.publicRouter); // raise a concern without logging in
app.use('/api/support', requireAuth, supportRoutes);
app.use('/api/admin/auth', adminLogin.router);
app.use('/api/admin/code', require('./admin/code').router);
app.use('/api/admin/meetings', adminMeetings.router);
app.use('/api/admin', adminRoutes);
app.use('/uploads', express.static(path.join(__dirname, '..', 'uploads'), { maxAge: '7d' }));
// Previews of code reviews from the admin Code page (only on the Render address)
app.use('/__preview', require('./admin/code').servePreview);

// In production, the same server also serves the built React app
const clientDist = path.join(__dirname, '..', '..', 'client', 'dist');
if (fs.existsSync(clientDist)) {
  // The service worker must always be fresh, or app updates get stuck
  app.get('/sw.js', (req, res) => { res.set('Cache-Control', 'no-cache'); res.sendFile(path.join(clientDist, 'sw.js')); });
  // Android app (Play Store / APK made with PWABuilder): proves the app and this site belong together,
  // so it opens full screen without a browser bar. Set TWA_SHA256 (from PWABuilder's signing key) on Render.
  // The fingerprint below is the Chat Net release key used by GitHub Actions (android/); it is public, not a secret.
  // TWA_SHA256 on Render can add more fingerprints (e.g. Play Store app signing), comma-separated.
  const APP_KEYS = ['F3:1C:A1:EA:65:DB:0F:45:C0:9D:81:99:88:A6:4D:C6:CC:A7:21:09:40:89:15:65:2D:4C:F9:B8:5B:8B:98:DD',
    ...String(process.env.TWA_SHA256 || '').split(',').map((s) => s.trim()).filter(Boolean)];
  app.get('/.well-known/assetlinks.json', (req, res) => res.json([{
    relation: ['delegate_permission/common.handle_all_urls'],
    target: { namespace: 'android_app', package_name: process.env.TWA_PACKAGE || 'in.co.chatnet.app', sha256_cert_fingerprints: APP_KEYS },
  }]));
  app.use(express.static(clientDist));
  // The admin panel is its own page (client/admin.html), so it never loads the user app's code or styles
  app.get(/^\/admin(\/.*)?$/, (req, res) => res.sendFile(path.join(clientDist, 'admin.html')));
  // Chat Net Bots console is its own page too (client/bots.html)
  app.get(/^\/bots(\/.*)?$/, (req, res) => res.sendFile(path.join(clientDist, 'bots.html')));
  app.get(/^\/(?!api|uploads|socket\.io).*/, (req, res) =>
    res.sendFile(path.join(clientDist, 'index.html'))
  );
}

setupSocket(io);
setupAdminSocket(io);

mongoose
  .connect(MONGO_URI)
  .then(() => {
    console.log('✅ Connected to MongoDB');
    adminLogin.bootstrapOwner();
    require('./migrations').runMigrations(); // one-time clean-ups (migrations.js)
    scheduler.start(io);
    require('./disappear').startSweeper(); // disappearing messages
    server.listen(PORT, () => console.log(`🚀 Chat Net server running on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('❌ Could not connect to MongoDB:', err.message);
    console.error('   Check MONGO_URI in server/.env');
    process.exit(1);
  });
