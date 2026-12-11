// YLC FWD Pocket – organiser alerts (buzz, meeting calls, announcements) and acknowledgements.
// Storage: Vercel Blob. Each alert and each acknowledgement is its own small JSON file,
// so nothing is ever overwritten and lists are always fresh.
import { put, list } from '@vercel/blob';

const TYPES = ['announce', 'meeting', 'buzz'];
const AUDIENCES = ['everyone', 'participants', 'leads', 'staff', 'speakers'];
const STATUSES = ['coming', 'cant', 'seen'];
const clip = (v, n) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const safeId = v => String(v ?? '').replace(/[^a-z0-9-]/gi, '').slice(0, 40);

async function readAll(prefix, max) {
  const { blobs } = await list({ prefix, limit: 1000 });
  blobs.sort((a, b) => new Date(b.uploadedAt) - new Date(a.uploadedAt));
  const items = await Promise.all(
    blobs.slice(0, max).map(b => fetch(b.url).then(r => (r.ok ? r.json() : null)).catch(() => null))
  );
  return items.filter(Boolean);
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') {
      const kind = req.query.kind || 'alerts';
      if (kind === 'acks') {
        const ids = String(req.query.ids || '').split(',').map(safeId).filter(Boolean).slice(0, 20);
        const out = {};
        await Promise.all(ids.map(async id => { out[id] = await readAll(`acks/${id}/`, 500); }));
        return res.status(200).json({ acks: out });
      }
      return res.status(200).json({ items: await readAll('alerts/', 40) });
    }

    if (req.method === 'POST') {
      const b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});

      if (b.kind === 'ack') {
        const alertId = safeId(b.alertId);
        if (!alertId || !STATUSES.includes(b.status)) return res.status(400).json({ error: 'Bad acknowledgement' });
        const ack = { alertId, status: b.status, name: clip(b.name, 60) || 'Someone', role: clip(b.role, 20), at: Date.now() };
        await put(`acks/${alertId}/${ack.at}.json`, JSON.stringify(ack), { access: 'public', addRandomSuffix: true, contentType: 'application/json' });
        return res.status(200).json({ ok: true });
      }

      if (!process.env.ORG_PIN || String(b.pin || '') !== process.env.ORG_PIN) {
        return res.status(401).json({ error: 'Wrong organiser PIN' });
      }
      if (b.kind === 'verify') return res.status(200).json({ ok: true });

      const type = TYPES.includes(b.type) ? b.type : 'announce';
      const alert = {
        id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
        type,
        title: clip(b.title, 80),
        body: clip(b.body, 500),
        place: clip(b.place, 80),
        time: clip(b.time, 20),
        audience: AUDIENCES.includes(b.audience) ? b.audience : 'everyone',
        from: clip(b.from, 40) || 'YLC Organisers',
        at: Date.now()
      };
      if (!alert.title) return res.status(400).json({ error: 'Add a title' });
      await put(`alerts/${alert.at}-${alert.id}.json`, JSON.stringify(alert), { access: 'public', addRandomSuffix: true, contentType: 'application/json' });
      return res.status(200).json({ ok: true, alert });
    }

    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    return res.status(500).json({ error: 'Server error' });
  }
}
