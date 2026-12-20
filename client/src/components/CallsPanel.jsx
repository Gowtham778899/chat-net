// Calls tab in the sidebar: your call history with call-back buttons. Styles: styles/calls.css
import { useEffect, useState } from 'react';
import Avatar from './Avatar';
import { api } from '../api';
import { callLabel, dayLabel, timeOf } from '../utils';
import { ArrowIcon, BackIcon, PhoneIcon, VideoIcon } from './Icons';

export default function CallsPanel({ me, online, onClose, onOpenChat, onCall, callBusy, refreshKey }) {
  const [calls, setCalls] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    api('/messages/calls')
      .then((d) => alive && setCalls(d.calls))
      .catch((e) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  return (
    <div className="panel">
      <div className="panel-header">
        <button className="icon-btn light" onClick={onClose} aria-label="Back"><BackIcon /></button>
        <h2>Calls</h2>
      </div>
      <div className="list">
        {calls === null && !error && <p className="empty-note">Loading calls…</p>}
        {error && <p className="empty-note">{error}</p>}
        {calls?.length === 0 && <p className="empty-note">No calls yet. Open a chat and tap 📞 or 🎥 to call someone.</p>}
        {calls?.map((c) => {
          const outgoing = String(c.from) === me._id;
          const label = callLabel(c, me._id);
          const video = c.call?.kind === 'video';
          return (
            <div key={c._id} className="row call-row">
              <button className="call-row-main" onClick={() => onOpenChat(c.user)} title={`Open chat with ${c.user.name}`}>
                <Avatar user={c.user} online={online[c.user._id] ?? c.user.online} />
                <div className="row-body">
                  <div className="row-top">
                    <span className={`row-name ${label.missed ? 'missed' : ''}`}>{c.user.name}</span>
                  </div>
                  <div className="row-bottom">
                    <span className={`row-preview call-dir ${label.missed ? 'missed' : ''}`}>
                      <ArrowIcon dir={outgoing ? 'out' : 'in'} />
                      {dayLabel(c.createdAt)}, {timeOf(c.createdAt)}
                      {label.sub && ` · ${label.sub}`}
                    </span>
                  </div>
                </div>
              </button>
              <button
                className="icon-btn call-again"
                disabled={callBusy}
                onClick={() => onCall(c.user, video ? 'video' : 'voice')}
                aria-label={`${video ? 'Video' : 'Voice'} call ${c.user.name}`}
                title={`${video ? 'Video' : 'Voice'} call`}
              >
                {video ? <VideoIcon /> : <PhoneIcon />}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
