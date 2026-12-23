const express = require('express');
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const CodeReview = require('../models/CodeReview');
const { requireAdmin, audit } = require('./auth');

/*
  Code page of the admin panel.
  Developers (owners, plus admins the owner gave "Code access") read and edit the
  project's files here. They never touch GitHub: the server uses the owner's
  GITHUB_TOKEN to read the repo, save their work on a separate branch and open a
  pull request. Only owners can merge it into main (Render then deploys it).

  Safety:
  - Secret-looking files (.env, keys, keystores) can't be read or changed.
  - GitHub workflow files (.github/) can be read but not changed, because
    workflows can read the repo's secrets.
  - Every submit, merge, reject, withdraw and note is in the activity log.

  Env: GITHUB_TOKEN (fine-grained, this repo only: Contents + Pull requests
  read/write), optional GITHUB_REPO (owner/name) and GITHUB_BRANCH (main).
*/

const router = express.Router();
const TOKEN = () => process.env.GITHUB_TOKEN;
const REPO = () => process.env.GITHUB_REPO || 'Gowtham778899/chat-net';
const BASE = () => process.env.GITHUB_BRANCH || 'main';
const MAX_FILE = 400 * 1024;
const MAX_FILES = 40;
const TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'chore'];

async function gh(path, { method = 'GET', body } = {}) {
  const r = await fetch(`https://api.github.com/repos/${REPO()}${path}`, {
    method,
    signal: AbortSignal.timeout(20000),
    headers: {
      Authorization: `Bearer ${TOKEN()}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'chat-net-admin',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status === 204) return null;
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const err = new Error(`GitHub: ${data.message || r.status}`);
    err.status = r.status;
    throw err;
  }
  return data;
}
module.exports._gh = { set: (fn) => { gh = fn; } }; // tests swap in a fake GitHub

const clean = (p) => String(p || '').trim().replace(/^\/+/, '');
const badPath = (p) => !p || p.length > 300 || p.includes('..') || p.includes('\\') || /^\.git\//.test(p) || /(^|\/)node_modules\//.test(p);
const secretPath = (p) => /(^|\/)\.env(\.|$)/i.test(p) || /\.(jks|keystore|pem|key|p12|pfx)$/i.test(p) || /(^|\/)(id_rsa|id_ed25519)/.test(p);
const lockedPath = (p) => /^\.github\//.test(p); // readable, not editable
const encPath = (p) => p.split('/').map(encodeURIComponent).join('/');

// ---------- Risk check for reviews ----------
// Merged code runs on the live server with all its secrets, so the review page flags
// added lines and files that could leak them or weaken security. Owners must tick
// "I've checked the flagged lines" before merging a change with high-risk flags.
const LINE_RULES = [
  ['high', /process\.env/, 'Reads a secret (process.env)'],
  ['high', /\b(fetch|axios|got|request)\s*\(|XMLHttpRequest|sendBeacon|new WebSocket\(|\bhttps?\.request\(/, 'Contacts a website or server'],
  ['high', /https?:\/\/(?!(www\.)?chatnet\.co\.in|localhost|127\.0\.0\.1)[a-z0-9.-]+\.[a-z]{2,}/i, 'Mentions an outside web address'],
  ['high', /child_process|\beval\s*\(|new Function\s*\(|\bexecSync\b|\bspawn\s*\(/, 'Runs commands or hidden code'],
  ['medium', /\bfs\.(write|unlink|rm|readFile)|require\(['"]fs['"]\)/, 'Reads or writes server files'],
  ['medium', /\b(passwordHash|bcrypt|jwt\.|tokenVersion|sessionVersion|requireRole|requireAdmin|apiKey|secret)\b/i, 'Touches passwords, logins or permissions'],
  ['medium', /atob\(|Buffer\.from\([^)]*['"]base64['"]|\\x[0-9a-f]{2}\\x[0-9a-f]{2}/i, 'Hidden (encoded) text'],
];
const FILE_RULES = [
  ['high', /(^|\/)package(-lock)?\.json$/, 'Adds or changes packages (new code from the internet)'],
  ['high', /^server\/src\/(index\.js|mailer\.js|routes\/auth\.js|admin\/(auth|code|login|routes)\.js|middleware\/)/, 'Login, email, admin or server start-up code'],
  ['medium', /^server\/src\/models\/(User|Admin)\.js$/, 'User or admin accounts'],
];
function risksFor(path, patch) {
  const out = [];
  for (const [level, re, why] of FILE_RULES) if (re.test(path)) out.push({ level, why, line: null });
  (patch || '').split('\n').forEach((l, i) => {
    if (!l.startsWith('+') || l.startsWith('+++')) return;
    for (const [level, re, why] of LINE_RULES) if (re.test(l)) out.push({ level, why, line: i });
  });
  return out;
}
const checksPassed = (checks) => checks.length > 0 && checks.every((c) => c.status === 'completed' && ['success', 'skipped', 'neutral'].includes(c.conclusion));

const isOwner = (a) => a.role === 'owner';
const canCode = (a) => isOwner(a) || !!a.codeAccess;

router.use(requireAdmin);
router.use((req, res, next) => (canCode(req.admin) ? next() : res.status(403).json({ error: 'You don’t have Code access. Ask the owner.' })));
router.use((req, res, next) => {
  if (req.path === '/status' || TOKEN()) return next();
  res.status(503).json({ error: 'The Code page isn’t set up yet: the owner needs to add GITHUB_TOKEN on Render.' });
});

const wrap = (fn) => (req, res) => fn(req, res).catch((err) => {
  console.error('code page:', err.message);
  res.status(err.status === 404 ? 404 : err.status === 409 || err.status === 422 ? 409 : 502).json({ error: err.message });
});

// Which branch may be read: main, or the branch of a review you can see.
async function allowedRef(req, ref) {
  if (!ref || ref === BASE()) return BASE();
  const r = await CodeReview.findOne({ branch: ref });
  if (!r || (!isOwner(req.admin) && String(r.author) !== String(req.admin._id))) throw Object.assign(new Error('Branch not found'), { status: 404 });
  return ref;
}
async function reviewFor(req) {
  const r = await CodeReview.findOne({ number: Number(req.params.n) });
  if (!r || (!isOwner(req.admin) && String(r.author) !== String(req.admin._id))) throw Object.assign(new Error('Review not found'), { status: 404 });
  return r;
}

router.get('/status', (req, res) => {
  res.json({ ready: !!TOKEN(), repo: REPO(), base: BASE(), canMerge: isOwner(req.admin) });
});

// All files of a branch (paths and sizes) + the commit it is at.
router.get('/tree', wrap(async (req, res) => {
  const ref = await allowedRef(req, String(req.query.ref || ''));
  const head = await gh(`/commits/${encodeURIComponent(ref)}`);
  const tree = await gh(`/git/trees/${head.commit.tree.sha}?recursive=1`);
  const files = tree.tree.filter((t) => t.type === 'blob' && !secretPath(t.path)).map((t) => ({ path: t.path, size: t.size, locked: lockedPath(t.path) }));
  res.json({ ref, sha: head.sha, files, truncated: !!tree.truncated });
}));

// One file's text.
router.get('/file', wrap(async (req, res) => {
  const path = clean(req.query.path);
  if (badPath(path) || secretPath(path)) return res.status(403).json({ error: 'This file can’t be opened here.' });
  const ref = await allowedRef(req, String(req.query.ref || ''));
  const f = await gh(`/contents/${encPath(path)}?ref=${encodeURIComponent(ref)}`);
  if (Array.isArray(f) || f.type !== 'file') return res.status(400).json({ error: 'Not a file' });
  if (f.size > MAX_FILE || !f.content) return res.json({ path, binary: true, size: f.size, locked: true });
  const buf = Buffer.from(f.content, 'base64');
  const binary = buf.includes(0);
  res.json({ path, size: f.size, binary, locked: binary || lockedPath(path), content: binary ? '' : buf.toString('utf8') });
}));

// Send changes for review: one commit on a new branch + a pull request.
// With { review: n } the commit is added to that open review instead (after feedback).
router.post('/submit', wrap(async (req, res) => {
  const type = TYPES.includes(req.body.type) ? req.body.type : null;
  const summary = String(req.body.summary || '').trim().replace(/\s+/g, ' ');
  const details = String(req.body.details || '').trim().slice(0, 4000);
  const changes = Array.isArray(req.body.changes) ? req.body.changes : [];
  if (!type) return res.status(400).json({ error: 'Pick a change type.' });
  if (summary.length < 3 || summary.length > 60) return res.status(400).json({ error: 'Write a short summary (3–60 characters).' });
  if (!changes.length) return res.status(400).json({ error: 'There are no changes to send.' });
  if (changes.length > MAX_FILES) return res.status(400).json({ error: `Send at most ${MAX_FILES} files at once.` });
  const items = [];
  for (const c of changes) {
    const path = clean(c.path);
    if (badPath(path) || secretPath(path) || lockedPath(path)) return res.status(403).json({ error: `You can’t change ${path || 'that file'} from here.` });
    if (c.deleted) { items.push({ path, mode: '100644', type: 'blob', sha: null }); continue; }
    const content = String(c.content ?? '');
    if (Buffer.byteLength(content) > MAX_FILE) return res.status(400).json({ error: `${path} is too big (max 400 KB).` });
    items.push({ path, mode: '100644', type: 'blob', content });
  }

  let review = null;
  let branch;
  if (req.body.review) {
    review = await reviewFor({ ...req, params: { n: req.body.review } });
    if (review.status !== 'open') return res.status(409).json({ error: 'That review is closed. Send a new one.' });
    if (String(review.author) !== String(req.admin._id)) return res.status(403).json({ error: 'Only the person who sent this review can add to it.' });
    branch = review.branch;
  } else {
    const slug = req.admin.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 20) || 'dev';
    branch = `code/${slug}-${Date.now().toString(36)}`;
  }

  const parent = await gh(`/commits/${encodeURIComponent(review ? branch : BASE())}`);
  const tree = await gh('/git/trees', { method: 'POST', body: { base_tree: parent.commit.tree.sha, tree: items } });
  const title = `${type}: ${summary}`;
  const message = `${title}\n\n${details ? `${details}\n\n` : ''}Signed-off-by: ${req.admin.name} <${req.admin.email}>`;
  const commit = await gh('/git/commits', {
    method: 'POST',
    body: { message, tree: tree.sha, parents: [parent.sha], author: { name: req.admin.name, email: req.admin.email, date: new Date().toISOString() } },
  });
  const paths = items.map((i) => i.path);

  if (review) {
    await gh(`/git/refs/heads/${encPath(branch)}`, { method: 'PATCH', body: { sha: commit.sha } });
    review.files = [...new Set([...review.files, ...paths])];
    review.notes.push({ byName: req.admin.name, byRole: req.admin.role, text: `Sent an update: ${title}` });
    await review.save();
  } else {
    await gh('/git/refs', { method: 'POST', body: { ref: `refs/heads/${branch}`, sha: commit.sha } });
    const pr = await gh('/pulls', {
      method: 'POST',
      body: { title, head: branch, base: BASE(), body: `${details || 'No details given.'}\n\n---\nSent from the Chat Net admin panel by ${req.admin.name} (${req.admin.email}).` },
    });
    review = await CodeReview.create({ number: pr.number, branch, title, body: details, author: req.admin._id, authorName: req.admin.name, authorEmail: req.admin.email, files: paths });
  }
  await audit(req, req.body.review ? 'code_updated' : 'code_submitted', 'code', review.number, { title, files: paths.length });
  res.status(201).json({ review: review.toObject() });
}));

// Owners see every review; others only their own.
router.get('/reviews', wrap(async (req, res) => {
  const q = isOwner(req.admin) ? {} : { author: req.admin._id };
  const reviews = await CodeReview.find(q).sort({ createdAt: -1 }).limit(100).lean();
  res.json({ reviews });
}));

// One review: the pull request, its changed files (diffs) and the build check.
router.get('/reviews/:n', wrap(async (req, res) => {
  const review = await reviewFor(req);
  const pr = await gh(`/pulls/${review.number}`);
  // Keep our status in step if someone merged/closed it on GitHub directly.
  if (review.status === 'open' && pr.state === 'closed') {
    review.status = pr.merged ? 'merged' : 'rejected';
    review.closedAt = new Date(pr.closed_at || Date.now());
    review.closedBy = 'GitHub';
    await review.save();
  }
  const files = await gh(`/pulls/${review.number}/files?per_page=100`);
  const checks = await checksFor(pr.head.sha);
  const fileList = files.map((f) => ({ path: f.filename, status: f.status, additions: f.additions, deletions: f.deletions, patch: f.patch || '', risks: risksFor(f.filename, f.patch) }));
  res.json({
    review: review.toObject(),
    canMerge: isOwner(req.admin),
    mine: String(review.author) === String(req.admin._id),
    repo: REPO(),
    pr: { state: pr.state, merged: pr.merged, mergeable: pr.mergeable, additions: pr.additions, deletions: pr.deletions, url: pr.html_url, headSha: pr.head.sha },
    files: fileList,
    risk: fileList.some((f) => f.risks.some((r) => r.level === 'high')) ? 'high' : fileList.some((f) => f.risks.length) ? 'medium' : 'none',
    checks,
    checksPassed: checksPassed(checks),
  });
}));

async function checksFor(sha) {
  try {
    const c = await gh(`/commits/${sha}/check-runs`);
    return c.check_runs.map((x) => ({ name: x.name, status: x.status, conclusion: x.conclusion }));
  } catch { return []; }
}

// ---------- Preview ----------
// GitHub's build check also builds a preview copy of the website (check.yml).
// We download it on demand into PREVIEW_DIR/pr-N and serve it at /__preview/pr-N/
// on the Render address (index.js), a different origin from chatnet.co.in, so the
// preview can't read anyone's chatnet.co.in login. Only website files: no secrets.
const PREVIEW_DIR = path.join(require('os').tmpdir(), 'chatnet-previews');
const previewHost = (req) => process.env.RENDER_EXTERNAL_HOSTNAME || req.get('host');
async function fetchPreview(number, sha) {
  const dir = path.join(PREVIEW_DIR, `pr-${number}`);
  const mark = path.join(dir, '.sha');
  if (fs.existsSync(mark) && fs.readFileSync(mark, 'utf8') === sha) return true;
  const runs = await gh(`/actions/runs?head_sha=${sha}&event=pull_request&per_page=10`);
  for (const run of runs.workflow_runs || []) {
    const arts = await gh(`/actions/runs/${run.id}/artifacts`);
    const art = (arts.artifacts || []).find((a) => a.name === `preview-pr-${number}` && !a.expired);
    if (!art) continue;
    const r = await fetch(art.archive_download_url, {
      headers: { Authorization: `Bearer ${TOKEN()}`, Accept: 'application/vnd.github+json', 'User-Agent': 'chat-net-admin' },
      signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) throw Object.assign(new Error(r.status === 403 || r.status === 401 ? 'GitHub: the token needs “Actions: Read-only” permission for previews.' : `GitHub: download failed (${r.status})`), { status: 502 });
    const zip = new AdmZip(Buffer.from(await r.arrayBuffer()));
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const e of zip.getEntries()) { // safe unpack: no paths outside dir
      if (e.isDirectory) continue;
      const out = path.join(dir, e.entryName);
      if (!out.startsWith(dir + path.sep)) continue;
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, e.getData());
    }
    fs.writeFileSync(mark, sha);
    // keep at most 5 previews on disk
    const all = fs.readdirSync(PREVIEW_DIR).map((n) => ({ n, t: fs.statSync(path.join(PREVIEW_DIR, n)).mtimeMs })).sort((a, b) => b.t - a.t);
    all.slice(5).forEach(({ n }) => fs.rmSync(path.join(PREVIEW_DIR, n), { recursive: true, force: true }));
    return true;
  }
  return false;
}

router.post('/reviews/:n/preview', wrap(async (req, res) => {
  const review = await reviewFor(req);
  if (review.status !== 'open') return res.status(409).json({ error: 'Previews are only for open reviews.' });
  const pr = await gh(`/pulls/${review.number}`);
  if (!checksPassed(await checksFor(pr.head.sha))) return res.status(409).json({ error: 'The preview is ready when the build check passes.' });
  if (!(await fetchPreview(review.number, pr.head.sha))) return res.status(404).json({ error: 'No preview found for this change yet. Try again in a minute.' });
  await audit(req, 'code_previewed', 'code', review.number, { title: review.title });
  res.json({ url: `https://${previewHost(req)}/__preview/pr-${review.number}/` });
}));

// Served by index.js
function servePreview(req, res, next) {
  const m = /^\/(pr-\d{1,6})(\/.*)?$/.exec(req.path);
  if (!m) return next();
  const host = process.env.RENDER_EXTERNAL_HOSTNAME;
  if (host && req.hostname !== host) return res.redirect(`https://${host}/__preview${req.path}`); // never on chatnet.co.in
  res.set('X-Robots-Tag', 'noindex, nofollow');
  const dir = path.join(PREVIEW_DIR, m[1]);
  if (!fs.existsSync(path.join(dir, 'index.html'))) return res.status(404).send('This preview isn’t loaded. Open it again from the admin panel (Code reviews → Preview).');
  const rel = decodeURIComponent(m[2] || '/');
  const file = path.join(dir, rel);
  if (file.startsWith(dir) && fs.existsSync(file) && fs.statSync(file).isFile()) return res.sendFile(file);
  res.sendFile(path.join(dir, /^\/admin(\/|$)/.test(rel) ? 'admin.html' : 'index.html'));
}

const note = (review, req, text) => review.notes.push({ byName: req.admin.name, byRole: req.admin.role, text });

// A review note (feedback from the owner, or a reply from the developer).
router.post('/reviews/:n/notes', wrap(async (req, res) => {
  const review = await reviewFor(req);
  const text = String(req.body.text || '').trim().slice(0, 2000);
  if (!text) return res.status(400).json({ error: 'Write a note.' });
  note(review, req, text);
  await review.save();
  gh(`/issues/${review.number}/comments`, { method: 'POST', body: { body: `**${req.admin.name}** (admin panel): ${text}` } }).catch(() => {});
  await audit(req, 'code_note', 'code', review.number, { title: review.title });
  res.json({ review: review.toObject() });
}));

// Owner: merge into main. Render deploys it after that.
router.post('/reviews/:n/merge', wrap(async (req, res) => {
  if (!isOwner(req.admin)) return res.status(403).json({ error: 'Only owners can merge.' });
  const review = await reviewFor(req);
  if (review.status !== 'open') return res.status(409).json({ error: 'This review is already closed.' });
  // Only merge what builds, and only after the owner confirms flagged lines were read.
  const pr = await gh(`/pulls/${review.number}`);
  if (!checksPassed(await checksFor(pr.head.sha))) return res.status(409).json({ error: 'The build check hasn’t passed. Wait for it to finish, or reject the change if it failed.' });
  const files = await gh(`/pulls/${review.number}/files?per_page=100`);
  const high = files.some((f) => risksFor(f.filename, f.patch).some((r) => r.level === 'high'));
  if (high && req.body.checkedRisks !== true) return res.status(409).json({ error: 'This change has high-risk lines. Read them and tick “I’ve checked the flagged lines” first.' });
  await gh(`/pulls/${review.number}/merge`, {
    method: 'PUT',
    body: {
      merge_method: 'squash',
      commit_title: `${review.title} (#${review.number})`,
      commit_message: `${review.body ? `${review.body}\n\n` : ''}Signed-off-by: ${review.authorName} <${review.authorEmail}>`,
    },
  });
  await gh(`/git/refs/heads/${encPath(review.branch)}`, { method: 'DELETE' }).catch(() => {});
  review.status = 'merged'; review.closedBy = req.admin.name; review.closedAt = new Date();
  note(review, req, 'Merged into main. It goes live after Render deploys it.');
  await review.save();
  await audit(req, 'code_merged', 'code', review.number, { title: review.title, author: review.authorEmail, highRisk: high });
  res.json({ review: review.toObject() });
}));

// Owner: reject (with a reason). The developer: withdraw their own.
router.post('/reviews/:n/close', wrap(async (req, res) => {
  const review = await reviewFor(req);
  const owner = isOwner(req.admin);
  const mine = String(review.author) === String(req.admin._id);
  if (!owner && !mine) return res.status(403).json({ error: 'Not allowed.' });
  if (review.status !== 'open') return res.status(409).json({ error: 'This review is already closed.' });
  const reason = String(req.body.reason || '').trim().slice(0, 2000);
  const withdrawn = mine && !owner ? true : !!req.body.withdraw && mine;
  if (reason) gh(`/issues/${review.number}/comments`, { method: 'POST', body: { body: `**${req.admin.name}** (admin panel): ${reason}` } }).catch(() => {});
  await gh(`/pulls/${review.number}`, { method: 'PATCH', body: { state: 'closed' } });
  await gh(`/git/refs/heads/${encPath(review.branch)}`, { method: 'DELETE' }).catch(() => {});
  review.status = withdrawn ? 'withdrawn' : 'rejected'; review.closedBy = req.admin.name; review.closedAt = new Date();
  note(review, req, withdrawn ? `Withdrawn.${reason ? ` ${reason}` : ''}` : `Rejected.${reason ? ` ${reason}` : ''}`);
  await review.save();
  await audit(req, withdrawn ? 'code_withdrawn' : 'code_rejected', 'code', review.number, { title: review.title, author: review.authorEmail });
  res.json({ review: review.toObject() });
}));

module.exports.router = router;
module.exports.paths = { badPath, secretPath, lockedPath };
module.exports.risksFor = risksFor;
module.exports.servePreview = servePreview;
