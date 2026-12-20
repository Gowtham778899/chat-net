// AI helper inside a chat: the round ✦ button and the panel with message ideas (reply, funny, polite…).
// Styles: styles/ai.css
import { useEffect, useState } from 'react';
import { api } from '../api';
import { CloseIcon, CopyIcon, RefreshIcon, SendIcon, SparkleIcon } from './Icons';

const CATS = [
  { id: 'flirty', label: 'Flirty', emoji: '💘' },
  { id: 'polite', label: 'Polite request', emoji: '🙏' },
  { id: 'reply', label: 'Reply ideas', emoji: '💬' },
  { id: 'friendly', label: 'Friendly', emoji: '😊' },
  { id: 'apology', label: 'Sorry', emoji: '🥺' },
  { id: 'wishes', label: 'Wishes', emoji: '🎉' },
  { id: 'formal', label: 'Formal', emoji: '💼' },
];

const load = (k, d) => {
  try { return localStorage.getItem(k) || d; } catch { return d; }
};
const save = (k, v) => {
  try { localStorage.setItem(k, v); } catch { /* ignore */ }
};

// Floating AI helper in the bottom-right corner of a chat.
// Suggests messages; "Use" puts one in the typing box, "Send" sends it straight away.
export default function AIAgent({ peer, messages, myId, onUse, onSend }) {
  const [open, setOpen] = useState(false);
  const [cat, setCat] = useState('flirty');
  const [to, setTo] = useState(() => load(`ai-to-${peer._id}`, 'girl'));
  const [topic, setTopic] = useState('');
  const [list, setList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [source, setSource] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(-1);

  useEffect(() => {
    setTo(load(`ai-to-${peer._id}`, 'girl'));
    setList([]);
    setTopic('');
  }, [peer._id]);

  const ask = async (category = cat, recipient = to) => {
    setBusy(true);
    setError('');
    try {
      const context = messages
        .filter((m) => m.type === 'text' && m.text)
        .slice(-10)
        .map((m) => ({ mine: m.from === myId, text: m.text }));
      const d = await api('/ai/suggest', { method: 'POST', body: { category, recipient, topic, context } });
      setList(d.suggestions);
      setSource(d.source);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const pickCat = (id) => {
    setCat(id);
    ask(id, to);
  };
  const pickTo = (v) => {
    setTo(v);
    save(`ai-to-${peer._id}`, v);
    if (list.length) ask(cat, v);
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && !list.length) ask();
  };

  const copy = async (s, i) => {
    try {
      await navigator.clipboard.writeText(s);
      setCopied(i);
      setTimeout(() => setCopied(-1), 1200);
    } catch { /* ignore */ }
  };

  return (
    <>
      <button className={`ai-fab ${open ? 'open' : ''}`} onClick={toggle} aria-label="AI message helper" title="AI message helper">
        <span className="ai-fab-core">{open ? <CloseIcon size={22} /> : <SparkleIcon size={24} />}</span>
        {!open && <span className="ai-fab-label">AI</span>}
      </button>

      {open && (
        <div className="ai-panel" role="dialog" aria-label="AI message helper">
          <div className="ai-head">
            <span className="ai-avatar"><SparkleIcon size={18} /></span>
            <div>
              <strong>Chat Net AI</strong>
              <small>Message ideas for {peer.name}</small>
            </div>
          </div>

          <div className="ai-to">
            <span>Talking to</span>
            <div className="ai-seg">
              <button className={to === 'girl' ? 'on' : ''} onClick={() => pickTo('girl')}>👧 Girl</button>
              <button className={to === 'boy' ? 'on' : ''} onClick={() => pickTo('boy')}>👦 Boy</button>
            </div>
          </div>

          <div className="ai-cats">
            {CATS.map((c) => (
              <button key={c.id} className={cat === c.id ? 'on' : ''} onClick={() => pickCat(c.id)}>
                <span>{c.emoji}</span> {c.label}
              </button>
            ))}
          </div>

          <form className="ai-ask" onSubmit={(e) => { e.preventDefault(); ask(); }}>
            <input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="What do you want to say? (optional)" maxLength={300} />
            <button type="submit" disabled={busy} aria-label="Get suggestions"><RefreshIcon size={16} /></button>
          </form>

          <div className="ai-list">
            {busy && (
              <div className="ai-loading"><span /><span /><span /> Thinking…</div>
            )}
            {!busy && error && <p className="ai-note">{error}</p>}
            {!busy && list.map((s, i) => (
              <div key={i} className="ai-item" style={{ animationDelay: `${i * 60}ms` }}>
                <p onClick={() => { onUse(s); setOpen(false); }} title="Put in the typing box">{s}</p>
                <div className="ai-actions">
                  <button onClick={() => copy(s, i)} aria-label="Copy">{copied === i ? '✓' : <CopyIcon />}</button>
                  <button onClick={() => { onUse(s); setOpen(false); }}>Use</button>
                  <button className="ai-send" onClick={() => onSend(s)} aria-label="Send now"><SendIcon size={15} /></button>
                </div>
              </div>
            ))}
          </div>
          {source === 'builtin' && !busy && (
            <p className="ai-foot">Showing ready-made ideas. Add a free AI key on the server for suggestions that fit your chat.</p>
          )}
        </div>
      )}
    </>
  );
}
