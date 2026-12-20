// Quizzes & flashcards made by AI from notes, PDFs or chats, plus the full-screen quiz player.
// Styles: styles/study.css
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { SubPanel } from './AccountPanels';
import Avatar from './Avatar';
import Modal from './Modal';
import { api } from '../api';
import { shrinkImage, whenText } from '../utils';

const SOURCES = [['text', '📝 Notes'], ['chat', '💬 A chat'], ['file', '📷 Photo / PDF']];

export function QuizzesPanel({ me, conversations = [], onBack }) {
  const [sets, setSets] = useState(null);
  const [making, setMaking] = useState(false);
  const [playing, setPlaying] = useState(null);
  const [sharing, setSharing] = useState(null);
  const [error, setError] = useState('');
  const load = () => api('/study/sets').then((d) => setSets(d.sets)).catch((e) => setError(e.message));
  useEffect(() => { load(); }, []);
  const del = async (s) => { if (!confirm(`Delete “${s.title}”?`)) return; await api(`/study/sets/${s._id}`, { method: 'DELETE' }).catch(() => {}); load(); };
  return (
    <SubPanel title="🧠 Quizzes & flashcards" onBack={onBack}>
      {making ? <NewSet conversations={conversations} onCancel={() => setMaking(false)} onMade={(s) => { setMaking(false); load(); setPlaying(s._id); }} />
        : <button className="btn-primary st-add" onClick={() => setMaking(true)}>＋ Make a quiz</button>}
      {error && <div className="auth-error acc-pad">{error}</div>}
      {!sets ? <p className="empty-note">Loading…</p> : sets.length === 0 && !making ? (
        <p className="empty-note">Paste your notes, pick a class chat, or upload a photo/PDF of a chapter. The AI makes practice questions and flashcards from it.</p>
      ) : (
        <div className="acc-card pad">
          {sets.map((s) => (
            <div key={s._id} className="qz-row">
              <button className="qz-main" onClick={() => setPlaying(s._id)}>
                <span className="qz-ic">🧠</span>
                <div><strong>{s.title}</strong><small>{[s.subject, `${s.counts.questions} questions`, `${s.counts.cards} cards`, s.best ? `best ${s.best.score}/${s.best.total}` : null].filter(Boolean).join(' · ')}</small></div>
              </button>
              <button className="icon-btn" title="Share in a chat" aria-label="Share" onClick={() => setSharing(s)}>↗</button>
              <button className="icon-btn" title="Delete" aria-label="Delete" onClick={() => del(s)}>✕</button>
            </div>
          ))}
        </div>
      )}
      {playing && <QuizPlayer id={playing} onClose={() => { setPlaying(null); load(); }} />}
      {sharing && <ShareSetDialog set={sharing} conversations={conversations} onClose={() => setSharing(null)} />}
    </SubPanel>
  );
}

function NewSet({ conversations, onCancel, onMade }) {
  const [src, setSrc] = useState('text');
  const [text, setText] = useState('');
  const [chat, setChat] = useState(null);
  const [file, setFile] = useState(null);
  const [nq, setNq] = useState(10);
  const [nc, setNc] = useState(10);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const fileRef = useRef(null);
  const pick = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    if (f.type === 'application/pdf') { if (f.size > 12 * 1024 * 1024) return setError('PDF must be under 12 MB.'); setFile(f); }
    else setFile(await shrinkImage(f, 2000, 0.88));
  };
  const go = async () => {
    const form = new FormData();
    form.append('questions', String(nq)); form.append('cards', String(nc));
    if (src === 'text') form.append('text', text);
    if (src === 'chat') form.append(chat.isGroup ? 'group' : 'to', chat._id);
    if (src === 'file') form.append('file', file, file.name || 'notes.jpg');
    setBusy(true); setError('');
    try { const d = await api('/study/sets', { method: 'POST', form }); onMade(d.set); }
    catch (err) { if (!err.upgrade) setError(err.message); } finally { setBusy(false); }
  };
  const ready = src === 'text' ? text.trim().length >= 40 : src === 'chat' ? !!chat : !!file;
  return (
    <div className="acc-card pad">
      <div className="chip-row">{SOURCES.map(([k, l]) => <button key={k} className={src === k ? 'on' : ''} onClick={() => setSrc(k)}>{l}</button>)}</div>
      {src === 'text' && <textarea className="qz-notes" rows={7} maxLength={20000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste your notes or a chapter summary here…" />}
      {src === 'chat' && (
        <div className="split-list qz-chats">
          {conversations.map((c) => c.user).map((u) => (
            <button key={u._id} className={`split-row ${chat?._id === u._id ? 'on' : ''}`} onClick={() => setChat(u)}><Avatar user={u} size={28} /><span>{u.name}</span><i>{chat?._id === u._id ? '✓' : ''}</i></button>
          ))}
          <p className="ai-note">Uses the last 150 messages of that chat — great for class groups.</p>
        </div>
      )}
      {src === 'file' && (
        <>
          <button className="btn-primary small" onClick={() => fileRef.current?.click()}>{file ? `📎 ${file.name || 'Photo ready'}` : 'Choose a photo or PDF'}</button>
          <input ref={fileRef} type="file" accept="image/*,application/pdf" hidden onChange={pick} />
          <p className="ai-note">A clear photo of a textbook page or your notes, or a PDF up to 12 MB.</p>
        </>
      )}
      <div className="qz-counts">
        <label>Questions <select value={nq} onChange={(e) => setNq(Number(e.target.value))}>{[5, 10, 15, 20].map((n) => <option key={n}>{n}</option>)}</select></label>
        <label>Flashcards <select value={nc} onChange={(e) => setNc(Number(e.target.value))}>{[0, 5, 10, 15, 20].map((n) => <option key={n}>{n}</option>)}</select></label>
      </div>
      {error && <div className="auth-error">{error}</div>}
      <div className="st-row"><button className="link-btn" onClick={onCancel}>Cancel</button><button className="btn-primary small" disabled={!ready || busy} onClick={go}>{busy ? 'Making your quiz…' : 'Make quiz'}</button></div>
    </div>
  );
}

export function ShareSetDialog({ set, conversations, onClose, onShared }) {
  const [busy, setBusy] = useState(null);
  const [done, setDone] = useState([]);
  const [error, setError] = useState('');
  const share = async (u) => {
    setBusy(u._id); setError('');
    try { const d = await api(`/study/sets/${set._id}/share`, { method: 'POST', body: u.isGroup ? { group: u._id } : { to: u._id } }); setDone((x) => [...x, u._id]); onShared?.(d.message); }
    catch (e) { setError(e.message); } finally { setBusy(null); }
  };
  return (
    <Modal title={`Share “${set.title}”`} onClose={onClose} className="tool-dialog">
      <p className="otp-sub">People in the chat can practise it and save a copy.</p>
      {error && <div className="auth-error">{error}</div>}
      <div className="split-list qz-chats">
        {conversations.map((c) => c.user).map((u) => (
          <button key={u._id} className={`split-row ${done.includes(u._id) ? 'on' : ''}`} disabled={busy === u._id || done.includes(u._id)} onClick={() => share(u)}>
            <Avatar user={u} size={28} /><span>{u.name}</span><i>{done.includes(u._id) ? 'Sent ✓' : busy === u._id ? '…' : ''}</i>
          </button>
        ))}
      </div>
    </Modal>
  );
}

// Full-screen practice: quiz mode or flashcards
export function QuizPlayer({ id, onClose }) {
  const [set, setSet] = useState(null);
  const [error, setError] = useState('');
  const [mode, setMode] = useState('quiz');
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState(null);
  const [score, setScore] = useState(0);
  const [finished, setFinished] = useState(false);
  const [flip, setFlip] = useState(false);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    api(`/study/sets/${id}`).then((d) => { setSet(d.set); if (!d.set.questions.length) setMode('cards'); }).catch((e) => setError(e.message));
  }, [id]);
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  const restart = (m = mode) => { setMode(m); setI(0); setPicked(null); setScore(0); setFinished(false); setFlip(false); };
  const q = set?.questions[i];
  const choose = (k) => { if (picked != null) return; setPicked(k); if (k === q.answer) setScore((s) => s + 1); };
  const next = () => {
    if (i + 1 < set.questions.length) { setI(i + 1); setPicked(null); return; }
    setFinished(true);
    api(`/study/sets/${id}/score`, { method: 'POST', body: { score } }).catch(() => {});
  };
  const copy = async () => { try { await api(`/study/sets/${id}/copy`, { method: 'POST' }); setSaved(true); } catch (e) { setError(e.message); } };
  const card = set?.cards[i];
  return createPortal(
    <div className="qz-player" role="dialog" aria-modal="true">
      <div className="qz-top">
        <button className="icon-btn light" onClick={onClose} aria-label="Close">✕</button>
        <strong>{set?.title || 'Quiz'}</strong>
        <div className="chip-row">
          {set?.questions.length > 0 && <button className={mode === 'quiz' ? 'on' : ''} onClick={() => restart('quiz')}>Quiz</button>}
          {set?.cards.length > 0 && <button className={mode === 'cards' ? 'on' : ''} onClick={() => restart('cards')}>Flashcards</button>}
        </div>
      </div>
      <div className="qz-stage">
        {error && <div className="auth-error">{error}</div>}
        {!set && !error && <p className="vo-msg">Loading…</p>}
        {set && mode === 'quiz' && !finished && q && (
          <div className="qz-card">
            <div className="qz-progress"><i style={{ width: `${((i + (picked != null ? 1 : 0)) / set.questions.length) * 100}%` }} /></div>
            <small>Question {i + 1} of {set.questions.length} · score {score}</small>
            <h3>{q.q}</h3>
            <div className="qz-opts">
              {q.options.map((o, k) => (
                <button key={k} className={picked == null ? '' : k === q.answer ? 'right' : k === picked ? 'wrong' : 'dim'} onClick={() => choose(k)}>
                  <span>{'ABCD'[k]}</span>{o}
                </button>
              ))}
            </div>
            {picked != null && (
              <>
                <p className={`qz-verdict ${picked === q.answer ? 'right' : 'wrong'}`}>{picked === q.answer ? '✓ Correct!' : `✗ The answer is ${'ABCD'[q.answer]}.`} {q.explain}</p>
                <button className="btn-primary" onClick={next}>{i + 1 < set.questions.length ? 'Next' : 'See score'}</button>
              </>
            )}
          </div>
        )}
        {set && mode === 'quiz' && finished && (
          <div className="qz-card qz-done">
            <span className="qz-big">{score === set.questions.length ? '🏆' : score / set.questions.length >= 0.6 ? '🎉' : '💪'}</span>
            <h3>{score} / {set.questions.length}</h3>
            <p>{score === set.questions.length ? 'Perfect score!' : score / set.questions.length >= 0.6 ? 'Nice work. Try again for a perfect score.' : 'Keep practising. You’ll get there.'}</p>
            <button className="btn-primary" onClick={() => restart('quiz')}>Try again</button>
            {set.cards.length > 0 && <button className="link-btn center" onClick={() => restart('cards')}>Revise with flashcards</button>}
          </div>
        )}
        {set && mode === 'cards' && card && (
          <div className="qz-cards">
            <small>Card {i + 1} of {set.cards.length} · tap to flip</small>
            <button className={`qz-flash ${flip ? 'flipped' : ''}`} onClick={() => setFlip((f) => !f)}>
              <span className="front">{card.front}</span>
              <span className="back">{card.back}</span>
            </button>
            <div className="st-row">
              <button className="btn-primary small" disabled={i === 0} onClick={() => { setI(i - 1); setFlip(false); }}>‹ Back</button>
              <button className="btn-primary small" disabled={i + 1 >= set.cards.length} onClick={() => { setI(i + 1); setFlip(false); }}>Next ›</button>
            </div>
          </div>
        )}
        {set && set.mine === false && <button className="link-btn center qz-save" disabled={saved} onClick={copy}>{saved ? 'Saved to your quizzes ✓' : '＋ Save to my quizzes'}</button>}
        {set && <p className="ai-note center">Made by AI {set.createdAt ? `· ${whenText(set.createdAt)}` : ''}. Double-check anything that looks wrong.</p>}
      </div>
    </div>,
    document.body
  );
}
