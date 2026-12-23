import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';

/*
  Chat Net Bots console (chatnet.co.in/bots), like Telegram's BotFather but as a website.
  Server: server/src/routes/bots.js (manage), routes/botApi.js (Bot API), bots/engine.js (answers).

  Pages (hash routes): #/            my bots
                       #/new         create a bot
                       #/bot/:id/:tab  edit (replies | ai | api | settings)
*/

const MODES = {
  nocode: { icon: '🧩', name: 'No-code bot', text: 'Commands, buttons and keyword replies. No programming.' },
  ai: { icon: '✨', name: 'AI bot', text: 'Describe its personality; it answers with AI. Commands still work.' },
  api: { icon: '🧑‍💻', name: 'Developer bot', text: 'Your own code controls it through the Bot API (like Telegram).' },
};

function useRoute() {
  const read = () => (location.hash.replace(/^#/, '') || '/').split('/').filter(Boolean);
  const [parts, setParts] = useState(read);
  useEffect(() => { const f = () => setParts(read()); window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  return parts;
}
const go = (path) => { location.hash = path; };

function Avatar({ user, size = 44 }) {
  return <span className="bots-avatar" style={{ width: size, height: size, background: user?.avatarColor || '#7c8cff', fontSize: size * 0.42 }}>{(user?.name || '?')[0].toUpperCase()}</span>;
}

export default function BotsApp() {
  const [me, setMe] = useState(undefined);
  const [toast, setToast] = useState(null);
  const parts = useRoute();
  const notify = useCallback((text, bad) => { setToast({ text, bad }); setTimeout(() => setToast(null), 3500); }, []);
  useEffect(() => { api('/auth/me').then((d) => setMe(d.user)).catch(() => setMe(null)); }, []);

  let page;
  if (me === undefined) page = <p className="bots-muted bots-center">Loading…</p>;
  else if (!me) page = (
    <div className="bots-card bots-login">
      <h2>Log in to make bots</h2>
      <p className="bots-muted">Bots belong to your Chat Net account. Log in, then come back to this page.</p>
      <a className="btn-primary" href="/">Log in to Chat Net</a>
    </div>
  );
  else if (parts[0] === 'new') page = <NewBot notify={notify} />;
  else if (parts[0] === 'bot' && parts[1]) page = <BotEditor key={parts[1]} id={parts[1]} tab={parts[2] || 'replies'} notify={notify} />;
  else page = <MyBots />;

  return (
    <div className="bots-app">
      <header className="bots-top">
        <a href="#/" className="bots-brand"><img src="/logo.png" alt="" width="36" height="36" /><span>Chat <b>Net</b> <em>Bots</em></span></a>
        <span className="spacer" />
        <a className="bots-link" href="#/docs" onClick={(e) => { e.preventDefault(); go('/'); setTimeout(() => document.getElementById('how')?.scrollIntoView({ behavior: 'smooth' }), 50); }}>How it works</a>
        <a className="bots-link" href="/">Open Chat Net →</a>
      </header>
      <main className="bots-main">{page}</main>
      {toast && <div className={`bots-toast ${toast.bad ? 'bad' : ''}`} role="status">{toast.text}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- My bots
function MyBots() {
  const [bots, setBots] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { api('/bots').then((d) => setBots(d.bots)).catch((e) => setError(e.message)); }, []);
  return (
    <>
      <section className="bots-hero">
        <div>
          <h1>Make your own bot 🤖</h1>
          <p>Bots are chat accounts that answer by themselves. People find them by username, tap <b>Start</b> and chat, in private or in groups.</p>
        </div>
        <button className="btn-primary" onClick={() => go('/new')}>＋ Create a bot</button>
      </section>
      {error && <p className="bots-error">{error}</p>}
      {bots && !bots.length && <div className="bots-card bots-empty"><p>You don’t have any bots yet.</p><button className="btn-primary" onClick={() => go('/new')}>Create your first bot</button></div>}
      <div className="bots-grid">
        {bots?.map((b) => (
          <button key={b._id} className="bots-card bots-item" onClick={() => go(`/bot/${b._id}`)}>
            <Avatar user={b.user} />
            <div className="bots-item-main">
              <b>{b.user?.name}</b>
              <small>@{b.user?.username}</small>
              <span className="bots-chips">
                <span className="bots-chip">{MODES[b.mode].icon} {MODES[b.mode].name}</span>
                {b.disabled && <span className="bots-chip bad">Switched off by Chat Net</span>}
              </span>
            </div>
            <div className="bots-item-stats"><b>{b.stats.users || 0}</b><small>people</small></div>
          </button>
        ))}
      </div>
      <section className="bots-card bots-how" id="how">
        <h2>How it works</h2>
        <div className="bots-steps">
          <div><span>1</span><b>Create</b><p>Pick a name and a username ending in “bot”, like <code>pizza_bot</code>.</p></div>
          <div><span>2</span><b>Teach it</b><p>Add commands (<code>/menu</code>), buttons and keyword replies, give it an AI personality, or connect your own code.</p></div>
          <div><span>3</span><b>Share it</b><p>People search <code>@yourbot</code> in Chat Net and tap Start. Add it to groups too.</p></div>
        </div>
        <p className="bots-muted">Bots can’t message anyone first, people can block or report them, and Chat Net can switch off bots that break the rules.</p>
      </section>
    </>
  );
}

// ---------------------------------------------------------------- Create
function NewBot({ notify }) {
  const [form, setForm] = useState({ name: '', username: '', about: '', mode: 'nocode' });
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const suggest = (name) => `${name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 15) || 'my'}_bot`.replace(/__+/g, '_');
  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try { const d = await api('/bots', { method: 'POST', body: form }); notify('Bot created 🎉'); go(`/bot/${d.bot._id}`); }
    catch (err) { notify(err.message, true); }
    finally { setBusy(false); }
  };
  return (
    <form className="bots-card bots-form" onSubmit={submit}>
      <h2>Create a bot</h2>
      <label>Name<input required maxLength={40} value={form.name} placeholder="Pizza Palace" onChange={(e) => setForm({ ...form, name: e.target.value, username: touched ? form.username : suggest(e.target.value) })} /></label>
      <label>Username<div className="bots-at"><span>@</span><input required maxLength={20} value={form.username} placeholder="pizza_bot" onChange={(e) => { setTouched(true); setForm({ ...form, username: e.target.value.toLowerCase() }); }} /></div>
        <small className="bots-muted">Must end in “bot”. 5–20 letters, numbers or _. People search this to find your bot.</small></label>
      <label>Short description (optional)<input maxLength={140} value={form.about} placeholder="Order pizza and see today’s offers" onChange={(e) => setForm({ ...form, about: e.target.value })} /></label>
      <div className="bots-label">What kind of bot?</div>
      <div className="bots-modes">
        {Object.entries(MODES).map(([k, m]) => (
          <button type="button" key={k} className={`bots-mode ${form.mode === k ? 'on' : ''}`} onClick={() => setForm({ ...form, mode: k })}>
            <span>{m.icon}</span><b>{m.name}</b><small>{m.text}</small>
          </button>
        ))}
      </div>
      <div className="bots-actions"><button className="btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create bot'}</button><button type="button" className="btn-primary light" onClick={() => go('/')}>Cancel</button></div>
    </form>
  );
}

// ---------------------------------------------------------------- Edit
function BotEditor({ id, tab, notify }) {
  const [bot, setBot] = useState(null);
  const [draft, setDraft] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { api(`/bots/${id}`).then((d) => { setBot(d.bot); setDraft(toDraft(d.bot)); }).catch((e) => setError(e.message)); }, [id]);
  if (error) return <p className="bots-error">{error} <a href="#/">Back</a></p>;
  if (!bot || !draft) return <p className="bots-muted bots-center">Loading…</p>;

  const dirty = JSON.stringify(draft) !== JSON.stringify(toDraft(bot));
  const save = async () => {
    setSaving(true);
    try { const d = await api(`/bots/${id}`, { method: 'PATCH', body: draft }); setBot(d.bot); setDraft(toDraft(d.bot)); notify('Saved ✓'); }
    catch (e) { notify(e.message, true); }
    finally { setSaving(false); }
  };
  const tabs = [['replies', 'Replies & commands'], ...(draft.mode === 'ai' ? [['ai', 'AI personality']] : []), ['api', 'Developer API'], ['settings', 'Settings']];
  const set = (patch) => setDraft({ ...draft, ...patch });

  return (
    <div className="bots-editor">
      <div className="bots-card bots-head">
        <Avatar user={{ ...bot.user, name: draft.name }} size={56} />
        <div className="bots-head-main">
          <h2>{draft.name}</h2>
          <small>@{bot.user.username} · {MODES[draft.mode].icon} {MODES[draft.mode].name} · {bot.stats.users || 0} people · {bot.stats.messagesIn || 0} messages in</small>
          {bot.disabled && <p className="bots-error">Chat Net switched this bot off{bot.disabledReason ? `: ${bot.disabledReason}` : ''}. It won’t answer until an admin turns it back on.</p>}
        </div>
        <a className="btn-primary" href={`/?chat=${bot.user._id}`} target="_blank" rel="noreferrer">💬 Chat with your bot</a>
      </div>
      <nav className="bots-tabs">{tabs.map(([k, label]) => <a key={k} href={`#/bot/${id}/${k}`} className={tab === k ? 'on' : ''}>{label}</a>)}</nav>

      {tab === 'replies' && <Replies draft={draft} set={set} />}
      {tab === 'ai' && <AiTab draft={draft} set={set} />}
      {tab === 'api' && <ApiTab bot={bot} setBot={setBot} notify={notify} />}
      {tab === 'settings' && <Settings bot={bot} draft={draft} set={set} notify={notify} />}

      {tab !== 'api' && (
        <div className={`bots-savebar ${dirty ? 'show' : ''}`}>
          <span>{dirty ? 'You have unsaved changes' : 'All changes saved'}</span>
          <button className="btn-primary light" disabled={!dirty || saving} onClick={() => setDraft(toDraft(bot))}>Undo</button>
          <button className="btn-primary" disabled={!dirty || saving} onClick={save}>{saving ? 'Saving…' : 'Save'}</button>
        </div>
      )}
    </div>
  );
}
const toDraft = (b) => ({
  name: b.user.name, about: b.user.about || '', mode: b.mode, allowGroups: b.allowGroups, welcome: b.welcome || '', fallback: b.fallback || '',
  commands: (b.commands || []).map((c) => ({ command: c.command, description: c.description || '', reply: c.reply || '', buttons: (c.buttons || []).map((x) => ({ text: x.text, url: x.url || '' })) })),
  keywords: (b.keywords || []).map((k) => ({ words: k.words, exact: !!k.exact, reply: k.reply })),
  ai: { instructions: b.ai?.instructions || '' },
});

function Replies({ draft, set }) {
  const cmd = (i, patch) => set({ commands: draft.commands.map((c, j) => (j === i ? { ...c, ...patch } : c)) });
  const kw = (i, patch) => set({ keywords: draft.keywords.map((k, j) => (j === i ? { ...k, ...patch } : k)) });
  if (draft.mode === 'api') return <div className="bots-card"><p>This is a <b>Developer bot</b>: your code answers every message. Open <a href="#" onClick={(e) => { e.preventDefault(); location.hash = location.hash.replace(/\/[a-z]+$/, '') + '/api'; }}>Developer API</a>, or switch the type in Settings.</p></div>;
  return (
    <>
      <section className="bots-card">
        <h3>Welcome message</h3>
        <p className="bots-muted">Sent when someone taps <b>Start</b> (the /start command), unless you add your own /start below.</p>
        <textarea rows={3} maxLength={2000} value={draft.welcome} onChange={(e) => set({ welcome: e.target.value })} placeholder="Hi! 👋 I can show you our menu. Try /menu" />
      </section>

      <section className="bots-card">
        <div className="bots-row"><h3>Commands</h3><span className="spacer" />
          <button className="btn-primary small" onClick={() => set({ commands: [...draft.commands, { command: '', description: '', reply: '', buttons: [] }] })}>＋ Add command</button></div>
        <p className="bots-muted">People type <code>/command</code>. In groups, bots only answer commands, @mentions and replies to their own messages.</p>
        {!draft.commands.length && <p className="bots-muted">No commands yet. Example: <code>/menu</code> → “Margherita ₹199, Farmhouse ₹299…”</p>}
        {draft.commands.map((c, i) => (
          <div key={i} className="bots-rule">
            <div className="bots-rule-top">
              <div className="bots-at small"><span>/</span><input value={c.command} placeholder="menu" maxLength={32} onChange={(e) => cmd(i, { command: e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, '') })} /></div>
              <input value={c.description} placeholder="What it does (shown in /help)" maxLength={80} onChange={(e) => cmd(i, { description: e.target.value })} />
              <button className="bots-x" title="Remove command" onClick={() => set({ commands: draft.commands.filter((_, j) => j !== i) })}>✕</button>
            </div>
            <textarea rows={3} maxLength={2000} value={c.reply} placeholder="The bot’s reply" onChange={(e) => cmd(i, { reply: e.target.value })} />
            <div className="bots-buttons">
              <small className="bots-muted">Buttons under the reply (tap to send that text, or open a link):</small>
              {c.buttons.map((b, k) => (
                <div key={k} className="bots-button-row">
                  <input value={b.text} placeholder="Button text, e.g. /order" maxLength={40} onChange={(e) => cmd(i, { buttons: c.buttons.map((x, n) => (n === k ? { ...x, text: e.target.value } : x)) })} />
                  <input value={b.url} placeholder="Link (optional, https://…)" maxLength={300} onChange={(e) => cmd(i, { buttons: c.buttons.map((x, n) => (n === k ? { ...x, url: e.target.value } : x)) })} />
                  <button className="bots-x" onClick={() => cmd(i, { buttons: c.buttons.filter((_, n) => n !== k) })}>✕</button>
                </div>
              ))}
              {c.buttons.length < 8 && <button className="bots-add" onClick={() => cmd(i, { buttons: [...c.buttons, { text: '', url: '' }] })}>＋ Add button</button>}
            </div>
          </div>
        ))}
      </section>

      <section className="bots-card">
        <div className="bots-row"><h3>Keyword replies</h3><span className="spacer" />
          <button className="btn-primary small" onClick={() => set({ keywords: [...draft.keywords, { words: '', exact: false, reply: '' }] })}>＋ Add reply</button></div>
        <p className="bots-muted">When a message contains one of the words (separate with commas), the bot replies.</p>
        {draft.keywords.map((k, i) => (
          <div key={i} className="bots-rule">
            <div className="bots-rule-top">
              <input value={k.words} placeholder="price, cost, how much" maxLength={200} onChange={(e) => kw(i, { words: e.target.value })} />
              <label className="bots-check"><input type="checkbox" checked={k.exact} onChange={(e) => kw(i, { exact: e.target.checked })} /> whole message only</label>
              <button className="bots-x" onClick={() => set({ keywords: draft.keywords.filter((_, j) => j !== i) })}>✕</button>
            </div>
            <textarea rows={2} maxLength={2000} value={k.reply} placeholder="Reply" onChange={(e) => kw(i, { reply: e.target.value })} />
          </div>
        ))}
      </section>

      {draft.mode === 'nocode' && (
        <section className="bots-card">
          <h3>When nothing matches</h3>
          <p className="bots-muted">Sent in private chats when no command or keyword matches. Leave empty to stay quiet.</p>
          <textarea rows={2} maxLength={2000} value={draft.fallback} onChange={(e) => set({ fallback: e.target.value })} placeholder="Sorry, I didn’t get that. Try /help" />
        </section>
      )}
    </>
  );
}

function AiTab({ draft, set }) {
  return (
    <section className="bots-card">
      <h3>AI personality</h3>
      <p className="bots-muted">Tell the AI who the bot is and how to answer. Commands and keyword replies are checked first; everything else goes to the AI.</p>
      <textarea rows={10} maxLength={3000} value={draft.ai.instructions} onChange={(e) => set({ ai: { instructions: e.target.value } })}
        placeholder={'You are Pizza Palace’s friendly helper in Hyderabad.\nMenu: Margherita ₹199, Farmhouse ₹299, Paneer Tikka ₹329.\nWe deliver 11am–11pm. Answer in short, friendly messages. If asked something unrelated, gently bring the chat back to pizza.'} />
      <small className="bots-muted">{draft.ai.instructions.length}/3000 · Each bot can send a limited number of AI replies per day. The AI won’t pretend to be human and refuses harmful requests.</small>
    </section>
  );
}

function ApiTab({ bot, setBot, notify }) {
  const [token, setToken] = useState('');
  const [hook, setHook] = useState(bot.api.webhookUrl || '');
  const [secret, setSecret] = useState('');
  const base = `${location.origin}/api/bot/${token || '<TOKEN>'}`;
  const copy = (t) => navigator.clipboard.writeText(t).then(() => notify('Copied'), () => notify('Copy failed', true));
  const regen = async () => {
    if (bot.api.hasToken && !confirm('Make a new token? The old one stops working immediately.')) return;
    try { const d = await api(`/bots/${bot._id}/token`, { method: 'POST' }); setToken(d.token); setBot(d.bot); }
    catch (e) { notify(e.message, true); }
  };
  const saveHook = async (url) => {
    try { const d = await api(`/bots/${bot._id}/webhook`, { method: 'PUT', body: { url } }); setBot(d.bot); setHook(d.bot.api.webhookUrl || ''); setSecret(d.bot.webhookSecret || ''); notify(url ? 'Webhook saved' : 'Webhook removed'); }
    catch (e) { notify(e.message, true); }
  };
  return (
    <>
      {bot.mode !== 'api' && <div className="bots-card bots-note">This bot is a <b>{MODES[bot.mode].name}</b>, so Chat Net answers for it. Switch the type to <b>Developer bot</b> in Settings to let your code answer. The token can still send messages.</div>}
      <section className="bots-card">
        <h3>Secret token</h3>
        <p className="bots-muted">Your code uses this to control the bot. Keep it secret, like a password. Anyone with it can send messages as your bot.</p>
        {token ? (
          <div className="bots-token"><code>{token}</code><button className="btn-primary small" onClick={() => copy(token)}>Copy</button></div>
        ) : <p>{bot.api.hasToken ? <>A token exists (ends in <code>…{bot.api.tokenHint}</code>). It’s only shown once.</> : 'No token yet.'}</p>}
        {token && <p className="bots-warn">Copy it now. It won’t be shown again.</p>}
        <button className="btn-primary light small" onClick={regen}>{bot.api.hasToken ? 'Make a new token' : 'Get a token'}</button>
      </section>
      <section className="bots-card">
        <h3>How your code gets messages</h3>
        <p className="bots-muted"><b>Webhook</b>: Chat Net sends each message to your https address as JSON, with the header <code>X-ChatNet-Bot-Secret</code>. Leave it empty to fetch messages with <code>getUpdates</code> instead.</p>
        <div className="bots-token"><input value={hook} placeholder="https://your-server.com/chatnet-webhook" onChange={(e) => setHook(e.target.value)} />
          <button className="btn-primary small" onClick={() => saveHook(hook.trim())}>Save</button>
          {bot.api.webhookUrl && <button className="btn-primary light small" onClick={() => saveHook('')}>Remove</button>}</div>
        {secret && <p className="bots-warn">Webhook secret (check this header on your server): <code>{secret}</code></p>}
        {bot.api.lastError && <p className="bots-error">Last delivery failed: {bot.api.lastError}</p>}
      </section>
      <section className="bots-card bots-docs">
        <h3>Bot API</h3>
        <p className="bots-muted">Send <code>GET</code> or <code>POST</code> (JSON) to <code>{location.origin}/api/bot/&lt;TOKEN&gt;/&lt;method&gt;</code>. Answers look like <code>{'{ "ok": true, "result": … }'}</code>.</p>
        <table>
          <tbody>
            <tr><td><code>getMe</code></td><td>The bot’s name and username.</td></tr>
            <tr><td><code>getUpdates</code></td><td>New messages. <code>offset</code> = last update_id + 1, <code>timeout</code> up to 25 s (long polling). Kept 24 hours.</td></tr>
            <tr><td><code>sendMessage</code></td><td><code>chat_id</code>, <code>text</code>, optional <code>reply_to_message_id</code> and <code>buttons</code> <code>[{'{'}"text":"Yes"{'}'}, {'{'}"text":"Site","url":"https://…"{'}'}]</code>. Only to people who wrote to the bot, or groups it’s in.</td></tr>
            <tr><td><code>setWebhook</code> / <code>deleteWebhook</code> / <code>getWebhookInfo</code></td><td>Manage the webhook from code.</td></tr>
          </tbody>
        </table>
        <h4>Try it</h4>
        <pre>{`curl "${base}/getMe"`}</pre>
        <h4>A whole echo bot (Node.js 18+)</h4>
        <pre>{`const API = "${base}";
let offset = 0;
async function loop() {
  const r = await fetch(\`\${API}/getUpdates?timeout=25&offset=\${offset}\`).then((r) => r.json());
  for (const u of r.result || []) {
    offset = u.update_id + 1;
    const m = u.message;
    if (m.text) await fetch(\`\${API}/sendMessage\`, {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: m.chat.id, text: "You said: " + m.text }),
    });
  }
  loop();
}
loop();`}</pre>
        <h4>What an update looks like</h4>
        <pre>{`{ "update_id": 12,
  "message": { "message_id": "…", "date": 1766400000,
    "from": { "id": "…", "name": "Priya", "username": "priya_s" },
    "chat": { "id": "…", "type": "private" },   // or "group" with "title"
    "type": "text", "text": "/start" } }`}</pre>
      </section>
    </>
  );
}

function Settings({ bot, draft, set, notify }) {
  const del = async () => {
    if (prompt(`Type ${bot.user.username} to delete this bot for good.`) !== bot.user.username) return;
    try { await api(`/bots/${bot._id}`, { method: 'DELETE' }); notify('Bot deleted'); go('/'); }
    catch (e) { notify(e.message, true); }
  };
  return (
    <>
      <section className="bots-card bots-form">
        <h3>Profile</h3>
        <label>Name<input maxLength={40} value={draft.name} onChange={(e) => set({ name: e.target.value })} /></label>
        <label>Description<input maxLength={140} value={draft.about} onChange={(e) => set({ about: e.target.value })} /></label>
        <p className="bots-muted">Username: <b>@{bot.user.username}</b> (can’t be changed)</p>
      </section>
      <section className="bots-card">
        <h3>Type</h3>
        <div className="bots-modes">
          {Object.entries(MODES).map(([k, m]) => (
            <button type="button" key={k} className={`bots-mode ${draft.mode === k ? 'on' : ''}`} onClick={() => set({ mode: k })}><span>{m.icon}</span><b>{m.name}</b><small>{m.text}</small></button>
          ))}
        </div>
      </section>
      <section className="bots-card">
        <h3>Groups</h3>
        <label className="bots-check"><input type="checkbox" checked={draft.allowGroups} onChange={(e) => set({ allowGroups: e.target.checked })} /> People can add this bot to groups</label>
      </section>
      <section className="bots-card bots-danger">
        <h3>Delete bot</h3>
        <p className="bots-muted">The bot stops answering and disappears from search. This can’t be undone.</p>
        <button className="btn-primary danger" onClick={del}>Delete @{bot.user.username}</button>
      </section>
    </>
  );
}
