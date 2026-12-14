// YLC FWD Pocket – sends an organiser alert to phones with the app closed (Firebase Cloud Messaging).
// Needs FIREBASE_SERVICE_ACCOUNT (the service account JSON) as a Vercel environment variable.
import { initializeApp, cert, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';

function admin() {
  if (!getApps().length) initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT)) });
  return { auth: getAuth(), db: getFirestore(), fcm: getMessaging() };
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  if (!process.env.FIREBASE_SERVICE_ACCOUNT) return res.status(503).json({ error: 'Notifications are not set up yet' });
  try {
    const { auth, db, fcm } = admin();
    const token = String(req.headers.authorization || '').replace(/^Bearer /, '');
    const user = await auth.verifyIdToken(token).catch(() => null);
    if (!user || !user.email || !(await db.doc(`organisers/${user.email.toLowerCase()}`).get()).exists) return res.status(403).json({ error: 'Organisers only' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const snap = await db.doc(`alerts/${String(body.alertId || '').replace(/[^a-z0-9]/gi, '')}`).get();
    if (!snap.exists) return res.status(404).json({ error: 'Alert not found' });
    const a = snap.data();
    const subs = (await db.collection('pushTokens').get()).docs.map(d => ({ ref: d.ref, ...d.data() }))
      .filter(s => s.token && (a.audience === 'everyone' || !s.role || s.role === a.audience));
    const label = { buzz: 'Buzz', meeting: 'Meeting call', announce: 'Announcement' }[a.type] || 'Alert';
    const data = { id: a.id, type: a.type, title: a.title || '', body: [a.place, a.time].filter(Boolean).join(', ') || a.body || label, label };
    let sent = 0;
    for (let i = 0; i < subs.length; i += 500) {
      const chunk = subs.slice(i, i + 500);
      const r = await fcm.sendEachForMulticast({
        tokens: chunk.map(s => s.token), data,
        webpush: { headers: { Urgency: a.type === 'buzz' ? 'high' : 'normal', TTL: '3600' } },
        android: { priority: 'high', ttl: 3600 * 1000, notification: {
          title: (a.type === 'buzz' ? 'Buzz: ' : '') + data.title, body: data.body,
          channelId: a.type === 'buzz' ? 'buzz' : 'alerts', icon: 'ic_stat_ylc', color: '#F15822', tag: data.id
        } }
      });
      sent += r.successCount;
      await Promise.all(r.responses.map((x, k) => !x.success && /registration-token-not-registered|invalid-argument/.test(x.error?.code || '') ? chunk[k].ref.delete() : null));
    }
    return res.json({ ok: true, sent });
  } catch (e) {
    return res.status(500).json({ error: 'Could not send notifications' });
  }
}
