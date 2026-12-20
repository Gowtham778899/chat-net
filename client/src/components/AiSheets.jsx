// AI dialogs opened from a message or the chat menu: smart replies, translate, catch-up summary.
// Styles: styles/ai.css
import { useEffect, useState } from 'react';
import Modal from './Modal';
import { api } from '../api';

const TONES = [['polite', '🙂', 'Polite'], ['casual', '😎', 'Casual'], ['funny', '😄', 'Funny']];

// Three ready-made replies to a message, one per tone
export function SmartReplySheet({ m, onUse, onClose }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    api('/ai/smart-replies', { method: 'POST', body: { messageId: m._id } })
      .then((d) => alive && setState({ data: d }))
      .catch((e) => alive && setState({ error: e.message }));
    return () => { alive = false; };
  }, [m._id]);
  return (
    <Modal title="✨ Reply ideas" onClose={onClose} className="ai-sheet">
      <p className="ai-quote">“{m.text.length > 140 ? `${m.text.slice(0, 140)}…` : m.text}”</p>
      {state.loading && <div className="ai-loading"><span /><span /><span /> Thinking of replies…</div>}
      {state.error && <div className="auth-error">{state.error}</div>}
      {state.data && (
        <div className="ai-replies">
          {TONES.map(([k, ic, label]) => (
            <button key={k} className="ai-reply" onClick={() => onUse(state.data.replies[k])}>
              <small>{ic} {label}</small>
              <span>{state.data.replies[k]}</span>
            </button>
          ))}
          <p className="ai-note">Tap one to put it in your message box. You can edit it before sending.</p>
        </div>
      )}
    </Modal>
  );
}

export const LANGS = ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam', 'Marathi', 'Bengali', 'Gujarati', 'Punjabi', 'Urdu', 'Odia', 'Spanish', 'French', 'German', 'Arabic', 'Japanese', 'Korean', 'Chinese', 'Portuguese', 'Russian'];
const FAVOURITES = ['English', 'Hindi', 'Telugu', 'Tamil', 'Kannada', 'Malayalam'];
const LANG_KEY = 'chatnet_lang';
const savedLang = () => { try { return localStorage.getItem(LANG_KEY) || 'English'; } catch { return 'English'; } };

// Pick a language; the translation then appears under the message
export function TranslateSheet({ m, onDone, onClose }) {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [last] = useState(savedLang);
  const run = async (to) => {
    setBusy(to); setError('');
    try {
      const d = await api('/ai/translate', { method: 'POST', body: { messageId: m._id, to } });
      try { localStorage.setItem(LANG_KEY, to); } catch {}
      onDone(m._id, { text: d.translation, to: d.to, from: d.from });
      onClose();
    } catch (e) { setError(e.message); setBusy(''); }
  };
  return (
    <Modal title="🌐 Translate" onClose={onClose} className="ai-sheet">
      <p className="ai-quote">“{m.text.length > 140 ? `${m.text.slice(0, 140)}…` : m.text}”</p>
      <button className="btn-primary" disabled={!!busy} onClick={() => run(last)}>{busy === last ? 'Translating…' : `Translate to ${last}`}</button>
      <p className="ai-note">or pick another language</p>
      <div className="lang-chips">
        {[...new Set([...FAVOURITES])].filter((l) => l !== last).map((l) => <button key={l} disabled={!!busy} onClick={() => run(l)}>{busy === l ? '…' : l}</button>)}
      </div>
      <select className="lang-more" disabled={!!busy} value="" onChange={(e) => e.target.value && run(e.target.value)} aria-label="More languages">
        <option value="">More languages…</option>
        {LANGS.filter((l) => !FAVOURITES.includes(l) && l !== last).map((l) => <option key={l}>{l}</option>)}
      </select>
      {error && <div className="auth-error">{error}</div>}
    </Modal>
  );
}

// "Catch me up": a short summary of what you missed
export function CatchUpSheet({ peer, limit, onClose }) {
  const [state, setState] = useState({ loading: true });
  useEffect(() => {
    let alive = true;
    api('/ai/summary', { method: 'POST', body: { ...(peer.isGroup ? { group: peer._id } : { to: peer._id }), limit } })
      .then((d) => alive && setState({ data: d }))
      .catch((e) => alive && setState({ error: e.message }));
    return () => { alive = false; };
  }, [peer._id, peer.isGroup, limit]);
  return (
    <Modal title="✨ Catch me up" onClose={onClose} className="ai-sheet">
      {state.loading && <div className="ai-loading"><span /><span /><span /> Reading the last {limit} messages…</div>}
      {state.error && <div className="auth-error">{state.error}</div>}
      {state.data && (
        <>
          <ul className="catchup">{state.data.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <p className="ai-note">Summary of the last {state.data.count} messages in {peer.name}.{state.data.source === 'builtin' && ' (Basic summary)'}</p>
        </>
      )}
    </Modal>
  );
}
