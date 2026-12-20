// Premium 'Export chat': opens the whole chat as a printable page, which the browser can save as a PDF.
import { api } from '../api';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Premium: open the whole chat in a printable page → the browser's "Save as PDF"
export async function exportChat(peer, isGroup) {
  const w = window.open('', '_blank'); // open now (before await) so pop-up blockers allow it
  try {
    const d = await api(`/premium/export?${isGroup ? 'group' : 'to'}=${peer._id}`);
    let lastDay = '';
    const rows = d.messages.map((m) => {
      const t = new Date(m.at);
      const day = t.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
      const head = day !== lastDay ? `<h2>${esc(day)}</h2>` : '';
      lastDay = day;
      if (m.system) return `${head}<p class="sys">${esc(m.text)}</p>`;
      const mine = m.from === d.me;
      return `${head}<div class="m ${mine ? 'me' : ''}"><b>${esc(mine ? 'You' : d.people[m.from] || 'Someone')}</b><span class="t">${t.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })}${m.edited ? ' · edited' : ''}</span><div>${esc(m.text).replace(/\n/g, '<br>')}</div>${m.transcript ? `<div class="tr">📝 ${esc(m.transcript)}</div>` : ''}</div>`;
    }).join('');
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(d.title)} — Chat Net</title>
<style>body{font:13px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#222;max-width:760px;margin:24px auto;padding:0 16px}
header{border-bottom:2px solid #f0c38e;padding-bottom:10px;margin-bottom:10px}header h1{margin:0;font-size:20px}header p{margin:4px 0 0;color:#666}
h2{font-size:12px;color:#7a6aa8;text-align:center;margin:18px 0 8px;text-transform:uppercase;letter-spacing:.05em}
.m{border:1px solid #eee;border-radius:10px;padding:6px 10px;margin:4px 0;break-inside:avoid}.m.me{background:#fff7ec;border-color:#f6dcb8}
.m b{margin-right:8px}.t{color:#999;font-size:11px}.sys{text-align:center;color:#888;font-size:12px}.tr{margin-top:4px;color:#555;font-size:12px;border-left:3px solid #f0c38e;padding-left:8px}
.bar{position:sticky;top:0;background:#fff;padding:8px 0;text-align:right}.bar button{background:#f0c38e;border:0;border-radius:20px;padding:8px 16px;font-weight:600;cursor:pointer}
@media print{.bar{display:none}body{margin:0}}</style></head><body>
<div class="bar"><button onclick="print()">Save as PDF / Print</button></div>
<header><h1>${esc(d.title)}</h1><p>Exported from Chat Net on ${new Date(d.exportedAt).toLocaleString('en-IN')} · ${d.messages.length} messages${d.truncated ? ' (latest 10,000)' : ''}</p></header>
${rows || '<p>No messages.</p>'}</body></html>`;
    if (!w) throw new Error('Allow pop-ups for Chat Net to export the chat.');
    w.document.open(); w.document.write(html); w.document.close();
    setTimeout(() => { try { w.focus(); w.print(); } catch { /* user can press the button */ } }, 400);
  } catch (e) {
    w?.close();
    throw e;
  }
}
