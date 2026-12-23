import { useEffect, useMemo, useRef, useState } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState } from '@codemirror/state';
import { javascript } from '@codemirror/lang-javascript';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { oneDark } from '@codemirror/theme-one-dark';
import { adminApi, fmtAgo, fmtDate } from './adminApi';
import { Badge, Empty } from './ui';
import './admin-code.css';

/*
  Code page (#/code) and Code reviews (#/code-reviews, #/code-reviews/:n).
  Server: server/src/admin/code.js. Owners, and admins the owner gave "Code access",
  edit files here; "Send for review" opens a pull request on GitHub for them.
  Only owners merge. Unsent edits are kept in this browser (localStorage) per review.
*/

const TYPES = [
  ['feat', 'New feature'], ['fix', 'Bug fix'], ['style', 'Look / styling'], ['refactor', 'Code clean-up'],
  ['perf', 'Speed'], ['docs', 'Docs'], ['test', 'Tests'], ['chore', 'Other'],
];
const REVIEW_TONE = { open: 'orange', merged: 'green', rejected: 'red', withdrawn: 'grey' };
const langFor = (p) => {
  if (/\.(jsx?|mjs|cjs|tsx?)$/.test(p)) return [javascript({ jsx: true, typescript: /\.tsx?$/.test(p) })];
  if (/\.css$/.test(p)) return [css()];
  if (/\.html?$/.test(p)) return [html()];
  if (/\.(json|webmanifest)$/.test(p)) return [json()];
  if (/\.md$/.test(p)) return [markdown()];
  return [];
};
const draftKey = (me, review) => `cn-code-${me._id}-${review || 'main'}`;
const loadDraft = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const saveDraft = (k, changes) => { try { Object.keys(changes).length ? localStorage.setItem(k, JSON.stringify(changes)) : localStorage.removeItem(k); } catch { /* storage full or blocked */ } };

function NotReady({ me, status }) {
  return (
    <div className="adm-card">
      <h3>The Code page isn’t connected to GitHub yet</h3>
      {me.role === 'owner' ? (
        <ol className="code-steps">
          <li>On GitHub: <b>Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token</b>.</li>
          <li>Repository access: <b>Only select repositories → {status?.repo || 'chat-net'}</b>.</li>
          <li>Permissions: <b>Contents: Read and write</b> and <b>Pull requests: Read and write</b> (nothing else). Generate and copy it.</li>
          <li>On Render: your service → <b>Environment</b> → add <code>GITHUB_TOKEN</code> with that value → Save. Render restarts, then refresh this page.</li>
        </ol>
      ) : <p className="adm-muted">Ask the owner to finish the setup.</p>}
    </div>
  );
}

// ---------------------------------------------------------------- Editor
export function Code({ me, toast, go, query }) {
  const reviewNum = query.get('review') || '';
  const key = draftKey(me, reviewNum);
  const [status, setStatus] = useState(null);
  const [review, setReview] = useState(null);
  const [tree, setTree] = useState(null);
  const [error, setError] = useState('');
  const [changes, setChanges] = useState(() => loadDraft(key)); // path -> { content, deleted?, isNew? }
  const [cache, setCache] = useState({}); // path -> { content, locked, binary }
  const [tabs, setTabs] = useState([]);
  const [active, setActive] = useState('');
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(() => new Set(['client', 'client/src', 'server', 'server/src']));
  const [sending, setSending] = useState(false);
  const [ver, setVer] = useState(0); // bump to reload the editor after Undo

  useEffect(() => { saveDraft(key, changes); }, [key, changes]);

  useEffect(() => {
    (async () => {
      try {
        const s = await adminApi('/code/status'); setStatus(s);
        if (!s.ready) return;
        let ref = '';
        if (reviewNum) {
          const r = await adminApi(`/code/reviews/${reviewNum}`);
          if (r.review.status !== 'open' || !r.mine) { setError('You can only continue your own open review.'); return; }
          setReview(r.review); ref = r.review.branch;
        }
        setTree(await adminApi(`/code/tree?ref=${encodeURIComponent(ref)}`));
      } catch (e) { setError(e.message); }
    })();
  }, [reviewNum]);

  const ref = review?.branch || '';
  const openFile = async (path) => {
    setTabs((t) => (t.includes(path) ? t : [...t, path]));
    setActive(path);
    if (cache[path] || changes[path]?.isNew) return;
    try {
      const f = await adminApi(`/code/file?path=${encodeURIComponent(path)}&ref=${encodeURIComponent(ref)}`);
      setCache((c) => ({ ...c, [path]: f }));
    } catch (e) { toast(e.message, 'error'); }
  };
  const closeTab = (path) => {
    setTabs((t) => { const n = t.filter((x) => x !== path); if (active === path) setActive(n[n.length - 1] || ''); return n; });
  };
  const edit = (path, content) => setChanges((c) => {
    const orig = cache[path]?.content;
    if (!c[path]?.isNew && content === orig) { const { [path]: _, ...rest } = c; return rest; }
    return { ...c, [path]: { ...c[path], content, deleted: false } };
  });
  const undo = (path) => {
    if (!confirm(`Undo all your changes to ${path}?`)) return;
    setChanges((c) => { const { [path]: _, ...rest } = c; return rest; });
    setVer((v) => v + 1);
    if (changes[path]?.isNew) closeTab(path);
  };
  const del = (path) => {
    if (!confirm(`Delete ${path}? (Only after review and merge.)`)) return;
    if (changes[path]?.isNew) { setChanges((c) => { const { [path]: _, ...rest } = c; return rest; }); closeTab(path); return; }
    setChanges((c) => ({ ...c, [path]: { deleted: true } }));
  };
  const newFile = () => {
    const p = (prompt('New file path, e.g. client/src/components/Hello.jsx') || '').trim().replace(/^\/+/, '');
    if (!p) return;
    if (tree.files.some((f) => f.path === p) || changes[p]) return toast('That file already exists', 'error');
    if (/\.\.|\\|(^|\/)\.env|^\.github\//.test(p)) return toast('You can’t create that file here', 'error');
    setChanges((c) => ({ ...c, [p]: { content: '', isNew: true } }));
    setTabs((t) => [...t, p]); setActive(p);
  };

  const allPaths = useMemo(() => {
    if (!tree) return [];
    const s = new Set(tree.files.map((f) => f.path));
    Object.keys(changes).forEach((p) => s.add(p));
    return [...s].sort();
  }, [tree, changes]);
  const lockedSet = useMemo(() => new Set((tree?.files || []).filter((f) => f.locked).map((f) => f.path)), [tree]);

  const send = async (form) => {
    setSending(true);
    try {
      const list = Object.entries(changes).map(([path, c]) => (c.deleted ? { path, deleted: true } : { path, content: c.content }));
      const r = await adminApi('/code/submit', { method: 'POST', body: { ...form, changes: list, review: reviewNum || undefined } });
      setChanges({}); localStorage.removeItem(key);
      toast(reviewNum ? 'Update sent for review' : `Sent for review (#${r.review.number})`);
      go(`/code-reviews/${r.review.number}`);
    } catch (e) { toast(e.message, 'error'); }
    finally { setSending(false); }
  };

  if (status && !status.ready) return <div className="adm-page"><NotReady me={me} status={status} /></div>;
  if (error) return <div className="adm-page"><Empty>{error}</Empty></div>;
  if (!tree) return <div className="adm-page"><Empty>Loading the project…</Empty></div>;

  const cur = active && (changes[active]?.isNew ? { content: '', locked: false } : cache[active]);
  const curText = changes[active] && !changes[active].deleted ? changes[active].content : cur?.content;
  const locked = !!(cur?.locked || cur?.binary || lockedSet.has(active));
  const nChanged = Object.keys(changes).length;

  return (
    <div className="code-page">
      <div className="code-bar">
        <span className="code-branch">{review ? <>Updating review <b>#{review.number}</b> · {review.title}</> : <>Editing a copy of <b>{status.base}</b> · the live site changes only after an owner merges</>}</span>
        <button className="adm-btn ghost" onClick={() => go('/code-reviews')}>My reviews</button>
        <SendButton n={nChanged} changes={changes} review={review} sending={sending} onSend={send} onOpen={openFile} />
      </div>
      <div className="code-main">
        <aside className="code-files">
          <div className="code-files-head">
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a file…" />
            <button className="ghost" title="New file" onClick={newFile}>＋</button>
          </div>
          <FileTree paths={allPaths} filter={filter} open={open} setOpen={setOpen} active={active} changes={changes} locked={lockedSet} onOpen={openFile} />
        </aside>
        <section className="code-editor">
          <div className="code-tabs">
            {tabs.map((t) => (
              <span key={t} className={`code-tab ${t === active ? 'on' : ''} ${changes[t] ? 'changed' : ''}`} onClick={() => setActive(t)} title={t}>
                {t.split('/').pop()}<button onClick={(e) => { e.stopPropagation(); closeTab(t); }} aria-label="Close">×</button>
              </span>
            ))}
          </div>
          {!active ? (
            <div className="code-empty">
              <h3>Pick a file on the left to start</h3>
              <p className="adm-muted">Your edits are kept in this browser until you send them. Nothing goes live until an owner reviews and merges it.</p>
              {nChanged > 0 && <p><b>{nChanged}</b> file{nChanged > 1 ? 's' : ''} changed and not sent yet.</p>}
            </div>
          ) : changes[active]?.deleted ? (
            <div className="code-empty"><h3>{active} will be deleted</h3><button className="adm-btn ghost" onClick={() => undo(active)}>Keep this file</button></div>
          ) : !cur ? (
            <div className="code-empty adm-muted">Opening…</div>
          ) : (
            <>
              <div className="code-file-bar">
                <code>{active}</code>
                {locked && <Badge tone="grey">{cur.binary ? 'binary — read only' : 'read only'}</Badge>}
                {changes[active] && <Badge tone="orange">{changes[active].isNew ? 'new' : 'changed'}</Badge>}
                <span className="spacer" />
                {changes[active] && <button className="ghost" onClick={() => undo(active)}>Undo changes</button>}
                {!locked && <button className="ghost danger" onClick={() => del(active)}>Delete file</button>}
              </div>
              {cur.binary ? <div className="code-empty adm-muted">This file isn’t text, so it can’t be edited here.</div>
                : <Editor key={`${active}:${ver}`} path={active} text={curText ?? ''} readOnly={locked} onChange={(v) => edit(active, v)} />}
            </>
          )}
        </section>
      </div>
    </div>
  );
}

function Editor({ path, text, readOnly, onChange }) {
  const box = useRef(null);
  const cb = useRef(onChange);
  cb.current = onChange;
  useEffect(() => {
    const view = new EditorView({
      parent: box.current,
      state: EditorState.create({
        doc: text,
        extensions: [
          basicSetup, oneDark, ...langFor(path),
          EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly),
          EditorView.updateListener.of((u) => { if (u.docChanged) cb.current(u.state.doc.toString()); }),
        ],
      }),
    });
    return () => view.destroy();
  }, [path, readOnly]); // text is only the starting content
  return <div className="code-cm" ref={box} />;
}

function FileTree({ paths, filter, open, setOpen, active, changes, locked, onOpen }) {
  const row = (p, label, depth) => (
    <button key={p} className={`code-file ${p === active ? 'on' : ''} ${changes[p] ? (changes[p].deleted ? 'deleted' : 'changed') : ''}`} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => onOpen(p)} title={p}>
      {label}{locked.has(p) && <small> 🔒</small>}
    </button>
  );
  const f = filter.trim().toLowerCase();
  if (f) {
    const hits = paths.filter((p) => p.toLowerCase().includes(f)).slice(0, 200);
    return <div className="code-tree">{hits.length ? hits.map((p) => row(p, p, 0)) : <p className="adm-muted code-pad">No files match.</p>}</div>;
  }
  // Build folders from the paths
  const root = { dirs: {}, files: [] };
  for (const p of paths) {
    const parts = p.split('/'); let node = root;
    parts.slice(0, -1).forEach((d) => { node = node.dirs[d] ||= { dirs: {}, files: [] }; });
    node.files.push(p);
  }
  const hasChange = (prefix) => Object.keys(changes).some((p) => p.startsWith(`${prefix}/`));
  const render = (node, prefix, depth) => [
    ...Object.keys(node.dirs).sort().map((d) => {
      const full = prefix ? `${prefix}/${d}` : d;
      const isOpen = open.has(full);
      return (
        <div key={full}>
          <button className={`code-dir ${hasChange(full) ? 'changed' : ''}`} style={{ paddingLeft: 10 + depth * 14 }} onClick={() => setOpen((s) => { const n = new Set(s); n.has(full) ? n.delete(full) : n.add(full); return n; })}>
            {isOpen ? '▾' : '▸'} {d}
          </button>
          {isOpen && render(node.dirs[d], full, depth + 1)}
        </div>
      );
    }),
    ...node.files.map((p) => row(p, p.split('/').pop(), depth)),
  ];
  return <div className="code-tree">{render(root, '', 0)}</div>;
}

function SendButton({ n, changes, review, sending, onSend, onOpen }) {
  const [show, setShow] = useState(false);
  const [form, setForm] = useState({ type: 'feat', summary: '', details: '' });
  return (
    <div className="code-send">
      <button className="adm-btn" disabled={!n} onClick={() => setShow((v) => !v)}>{review ? 'Send update' : 'Send for review'}{n ? ` (${n})` : ''}</button>
      {show && n > 0 && (
        <form className="code-send-pop adm-card" onSubmit={(e) => { e.preventDefault(); onSend(form); }}>
          <h3>{review ? `Send an update to #${review.number}` : 'Send your changes for review'}</h3>
          <ul className="code-change-list">
            {Object.entries(changes).map(([p, c]) => (
              <li key={p}><Badge tone={c.deleted ? 'red' : c.isNew ? 'green' : 'orange'}>{c.deleted ? 'deleted' : c.isNew ? 'new' : 'changed'}</Badge> <button type="button" className="adm-linkbtn" onClick={() => onOpen(p)}>{p}</button></li>
            ))}
          </ul>
          <label>Type of change<select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>{TYPES.map(([v, l]) => <option key={v} value={v}>{l} ({v})</option>)}</select></label>
          <label>Summary<input value={form.summary} maxLength={60} required placeholder="e.g. add a dark mode to the login page" onChange={(e) => setForm({ ...form, summary: e.target.value })} /></label>
          <label>What did you change and why? (optional)<textarea rows={4} maxLength={4000} value={form.details} onChange={(e) => setForm({ ...form, details: e.target.value })} /></label>
          <p className="adm-muted">An owner reviews it before anything goes live. You can keep editing and send updates while it’s open.</p>
          <div className="adm-actions row"><button disabled={sending}>{sending ? 'Sending…' : 'Send'}</button><button type="button" className="ghost" onClick={() => setShow(false)}>Cancel</button></div>
        </form>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- Reviews
export function CodeReviews({ me, toast, go, id }) {
  const [list, setList] = useState(null);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (id) return;
    (async () => {
      try {
        const s = await adminApi('/code/status'); setStatus(s);
        if (s.ready) setList((await adminApi('/code/reviews')).reviews);
      } catch (e) { setError(e.message); }
    })();
  }, [id]);
  if (id) return <ReviewDetail key={id} n={id} me={me} toast={toast} go={go} />;
  if (status && !status.ready) return <div className="adm-page"><NotReady me={me} status={status} /></div>;
  return (
    <div className="adm-page">
      <div className="adm-toolbar"><button className="adm-btn" onClick={() => go('/code')}>Open the code editor</button>
        <span className="adm-muted">{me.role === 'owner' ? 'Every change sent from the admin panel. Only owners can merge.' : 'Changes you sent. An owner reviews and merges them.'}</span></div>
      {error && <Empty>{error}</Empty>}
      <div className="adm-card adm-table-wrap">
        <table className="adm-table">
          <thead><tr><th>#</th><th>Change</th><th>By</th><th>Files</th><th>Status</th><th>Sent</th></tr></thead>
          <tbody>
            {list?.map((r) => (
              <tr key={r.number} onClick={() => go(`/code-reviews/${r.number}`)}>
                <td>#{r.number}</td><td>{r.title}</td><td>{r.authorName}</td><td>{r.files.length}</td>
                <td><Badge tone={REVIEW_TONE[r.status]}>{r.status}</Badge></td><td>{fmtAgo(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {list && !list.length && <Empty>No changes sent yet.</Empty>}
        {!list && !error && <Empty>Loading…</Empty>}
      </div>
    </div>
  );
}

function ReviewDetail({ n, me, toast, go }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [noteText, setNoteText] = useState('');
  const [checkedRisks, setCheckedRisks] = useState(false); // owner ticked "I've checked the flagged lines"
  const load = () => adminApi(`/code/reviews/${n}`).then(setD).catch((e) => setError(e.message));
  useEffect(() => { load(); }, [n]);
  // While the build check runs, look again every 20 s
  useEffect(() => {
    if (!d || d.review.status !== 'open' || !d.checks.some((c) => c.status !== 'completed')) return undefined;
    const t = setTimeout(load, 20000); return () => clearTimeout(t);
  }, [d]);

  const act = async (path, body, msg) => {
    setBusy(true);
    try { await adminApi(`/code/reviews/${n}/${path}`, { method: 'POST', body }); toast(msg); await load(); }
    catch (e) { toast(e.message, 'error'); }
    finally { setBusy(false); }
  };
  if (error) return <div className="adm-page"><Empty>{error}</Empty></div>;
  if (!d) return <div className="adm-page"><Empty>Loading…</Empty></div>;
  const { review: r, pr, files, checks } = d;
  const failed = checks.some((c) => c.conclusion && !['success', 'skipped', 'neutral'].includes(c.conclusion));
  const running = checks.some((c) => c.status !== 'completed');
  const flagged = files.flatMap((f) => f.risks.map((r) => ({ ...r, path: f.path })));
  const highRisk = d.risk === 'high';
  const mergeBlock = !d.checksPassed ? (failed ? 'The build check failed, so this can’t be merged.' : 'Merge unlocks when the build check passes.')
    : pr.mergeable === false ? 'This change conflicts with the latest code.'
      : highRisk && !checkedRisks ? 'Tick the box above after reading the flagged lines.' : '';

  return (
    <div className="adm-page">
      <button className="adm-back" onClick={() => go('/code-reviews')}>← All code reviews</button>
      <div className="adm-card">
        <div className="code-review-head">
          <div>
            <h3>#{r.number} · {r.title}</h3>
            <p className="adm-muted">By {r.authorName} ({r.authorEmail}) · sent {fmtDate(r.createdAt)} · <span className="code-add">+{pr.additions}</span> <span className="code-del">−{pr.deletions}</span> in {files.length} file{files.length !== 1 ? 's' : ''}</p>
          </div>
          <Badge tone={REVIEW_TONE[r.status]}>{r.status}</Badge>
        </div>
        {r.body && <p className="code-body">{r.body}</p>}
        <div className="code-checks">
          <b>Build check:</b>{' '}
          {!checks.length ? <span className="adm-muted">not started yet (it appears within a minute)</span>
            : running ? <Badge tone="blue">running…</Badge>
              : failed ? <Badge tone="red">failed — the app doesn’t build with this change</Badge>
                : <Badge tone="green">passed</Badge>}
          {pr.mergeable === false && r.status === 'open' && <> <Badge tone="red">conflicts with main</Badge></>}
        </div>
        {/* Risk check: lines that could leak secrets or weaken security (server: risksFor in code.js) */}
        {d.risk !== 'none' && (
          <div className={`code-risk ${d.risk}`}>
            <b>{highRisk ? '⚠️ High-risk change — read the flagged lines carefully' : 'Heads-up — some lines touch sensitive code'}</b>
            <ul>{[...new Map(flagged.map((x) => [`${x.path}|${x.why}`, x])).values()].map((x) => (
              <li key={`${x.path}|${x.why}`}><Badge tone={x.level === 'high' ? 'red' : 'orange'}>{x.level}</Badge> {x.why} — <code>{x.path}</code></li>
            ))}</ul>
            <p className="adm-muted">Merged code runs on the live server with access to its secrets (database, email and AI keys). If you don’t understand a flagged line, ask in the notes or reject.</p>
            {highRisk && d.canMerge && r.status === 'open' && <label className="code-risk-ok"><input type="checkbox" checked={checkedRisks} onChange={(e) => setCheckedRisks(e.target.checked)} /> I’ve checked the flagged lines and they’re safe</label>}
          </div>
        )}
        {r.status === 'open' && (
          <div className="adm-actions row">
            {d.canMerge && <button disabled={busy || !!mergeBlock} title={mergeBlock} onClick={() => {
              if (!confirm(`Merge #${r.number} “${r.title}” into main?\n\nRender will deploy it to the live site in a few minutes.`)) return;
              act('merge', { checkedRisks }, 'Merged. Render is deploying it.');
            }}>Merge and deploy</button>}
            {d.checksPassed && <button className="ghost" disabled={busy} title="Open the website with this change in a new tab" onClick={async () => {
              const w = window.open('about:blank', '_blank'); // open now, so pop-up blockers allow it
              try {
                const p = await adminApi(`/code/reviews/${r.number}/preview`, { method: 'POST' });
                if (w) w.location.href = p.url; else window.open(p.url, '_blank');
              } catch (e) { w?.close(); toast(e.message, 'error'); }
            }}>▶ Preview</button>}
            <a className="adm-btn ghost" target="_blank" rel="noreferrer" title="Full editor with a terminal, running in your own browser (not on our server)"
              href={`https://stackblitz.com/github/${d.repo}/tree/${pr.headSha}/client`}>Open in StackBlitz ↗</a>
            {d.mine && <button className="ghost" onClick={() => go(`/code?review=${r.number}`)}>Keep editing</button>}
            {d.canMerge && !d.mine && <button className="danger ghost" disabled={busy} onClick={() => {
              const reason = prompt('Why are you rejecting it? (the developer sees this)'); if (reason === null) return;
              act('close', { reason }, 'Rejected');
            }}>Reject</button>}
            {d.mine && <button className="danger ghost" disabled={busy} onClick={() => { if (confirm('Withdraw this review? It will be closed.')) act('close', { withdraw: true }, 'Withdrawn'); }}>Withdraw</button>}
          </div>
        )}
        {r.status === 'open' && d.canMerge && mergeBlock && <p className="adm-muted code-block-why">🔒 {mergeBlock}</p>}
        {r.status === 'open' && <p className="adm-muted code-block-why">▶ <b>Preview</b> opens the website with this change in a new tab, on a separate address with real data (use a test account). <b>StackBlitz</b> gives a full editor and terminal in your own browser, without our server (logins and data won’t work there).</p>}
      </div>

      <div className="adm-card">
        <h3>Notes</h3>
        {r.notes.length ? r.notes.map((x, i) => (
          <div key={i} className="code-note"><b>{x.byName}</b> <small className="adm-muted">{x.byRole} · {fmtAgo(x.at)}</small><p>{x.text}</p></div>
        )) : <p className="adm-muted">No notes yet.</p>}
        {r.status === 'open' && (
          <form className="code-note-form" onSubmit={(e) => { e.preventDefault(); if (noteText.trim()) act('notes', { text: noteText }, 'Note added').then(() => setNoteText('')); }}>
            <textarea rows={2} value={noteText} onChange={(e) => setNoteText(e.target.value)} placeholder={d.canMerge && !d.mine ? 'Ask for changes, e.g. “Please rename this button”' : 'Reply or explain something'} />
            <button className="adm-btn" disabled={busy || !noteText.trim()}>Add note</button>
          </form>
        )}
      </div>

      {files.map((f) => (
        <div key={f.path} className="adm-card code-diff">
          <div className="code-diff-head"><code>{f.path}</code> <Badge tone={f.status === 'added' ? 'green' : f.status === 'removed' ? 'red' : 'orange'}>{f.status}</Badge> <span className="code-add">+{f.additions}</span> <span className="code-del">−{f.deletions}</span>
            {f.risks.length > 0 && <Badge tone={f.risks.some((x) => x.level === 'high') ? 'red' : 'orange'}>{f.risks.length} flag{f.risks.length > 1 ? 's' : ''}</Badge>}</div>
          {f.patch ? <pre>{f.patch.split('\n').map((l, i) => {
            const why = f.risks.filter((x) => x.line === i).map((x) => x.why);
            return <div key={i} title={why.join(' · ')} className={`${l.startsWith('@@') ? 'h' : l[0] === '+' ? 'a' : l[0] === '-' ? 'd' : ''} ${why.length ? 'flag' : ''}`}>{l || ' '}{why.length > 0 && <span className="code-flag">⚠ {why.join(' · ')}</span>}</div>;
          })}</pre>
            : <p className="adm-muted">No text changes to show (binary or very large file).</p>}
        </div>
      ))}
    </div>
  );
}
