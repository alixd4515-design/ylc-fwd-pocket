// YLC FWD Pocket – sends an organiser alert to phones with the app closed (Firebase Cloud Messaging).
// No key file: Vercel proves who it is to Google with its own short-lived token (Workload Identity Federation),
// and Google lets it act as the Firebase service account for a few minutes at a time.
import { getVercelOidcToken } from '@vercel/oidc';
import { ExternalAccountClient } from 'google-auth-library';

const PROJECT = 'ylc-fwd-pocket';
const PROJECT_NUMBER = '624080684233';
const SA = process.env.FIREBASE_SA_EMAIL || 'firebase-adminsdk-fbsvc@ylc-fwd-pocket.iam.gserviceaccount.com';
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

let client;
async function gToken() {
  client ||= ExternalAccountClient.fromJSON({
    type: 'external_account',
    audience: `//iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/vercel/providers/vercel`,
    subject_token_type: 'urn:ietf:params:oauth:token-type:jwt',
    token_url: 'https://sts.googleapis.com/v1/token',
    service_account_impersonation_url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SA}:generateAccessToken`,
    scopes: ['https://www.googleapis.com/auth/cloud-platform'],
    subject_token_supplier: { getSubjectToken: () => getVercelOidcToken() },
  });
  return (await client.getAccessToken()).token;
}

// Checks a Firebase sign-in token with Google and returns the signed-in account (or null).
async function signedInUser(idToken) {
  if (!idToken) return null;
  const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${process.env.FIREBASE_WEB_API_KEY || 'AIzaSyC-1vk59Zlrqlm8ZBjjIkFqicwyptbrSCE'}`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken }) });
  if (!r.ok) return null;
  return (await r.json()).users?.[0] || null;
}

const val = v => v == null ? undefined : v.stringValue ?? v.integerValue ?? v.booleanValue ?? v.doubleValue ?? v.timestampValue;
const fields = doc => Object.fromEntries(Object.entries(doc.fields || {}).map(([k, v]) => [k, val(v)]));

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  // GET /api/notify?check=1 answers only whether Vercel can reach Google (no data, no secrets).
  if (req.method === 'GET' && req.query?.check) { try { await gToken(); return res.json({ ready: true }); } catch (e) { return res.json({ ready: false, why: String(e?.message || e).slice(0, 160) }); } }
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  try {
    const user = await signedInUser(String(req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!user?.email) return res.status(403).json({ error: 'Organisers only' });
    const tok = await gToken();
    const H = { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' };
    const get = async path => { const r = await fetch(`${FS}/${path}`, { headers: H }); return r.ok ? r.json() : null; };

    if (!(await get(`organisers/${encodeURIComponent(user.email.toLowerCase())}`))) return res.status(403).json({ error: 'Organisers only' });
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const alertDoc = await get(`alerts/${String(body.alertId || '').replace(/[^a-z0-9]/gi, '')}`);
    if (!alertDoc) return res.status(404).json({ error: 'Alert not found' });
    const a = fields(alertDoc);

    const subs = [];
    let page = '';
    do {
      const r = await fetch(`${FS}/pushTokens?pageSize=300${page ? `&pageToken=${page}` : ''}`, { headers: H });
      const j = r.ok ? await r.json() : {};
      for (const d of j.documents || []) subs.push({ name: d.name, ...fields(d) });
      page = j.nextPageToken || '';
    } while (page);
    const targets = subs.filter(s => s.token && (a.audience === 'everyone' || !s.role || s.role === a.audience));

    const label = { buzz: 'Buzz', meeting: 'Meeting call', announce: 'Announcement' }[a.type] || 'Alert';
    const data = { id: a.id || '', type: a.type || '', title: a.title || '', body: [a.place, a.time].filter(Boolean).join(', ') || a.body || label, label };
    const send = async s => {
      const message = {
        token: s.token, data,
        webpush: { headers: { Urgency: a.type === 'buzz' ? 'high' : 'normal', TTL: '3600' } },
        android: { priority: 'HIGH', ttl: '3600s', notification: {
          title: (a.type === 'buzz' ? 'Buzz: ' : '') + data.title, body: data.body,
          channel_id: a.type === 'buzz' ? 'buzz' : 'alerts', icon: 'ic_stat_ylc', color: '#F15822', tag: data.id
        } }
      };
      const r = await fetch(`https://fcm.googleapis.com/v1/projects/${PROJECT}/messages:send`, { method: 'POST', headers: H, body: JSON.stringify({ message }) });
      if (r.ok) return 1;
      const err = await r.text();
      // Phone uninstalled the app or the token expired: forget it.
      if (r.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(err)) await fetch(`https://firestore.googleapis.com/v1/${s.name}`, { method: 'DELETE', headers: H });
      return 0;
    };
    let sent = 0;
    for (let i = 0; i < targets.length; i += 50) sent += (await Promise.all(targets.slice(i, i + 50).map(send))).reduce((x, y) => x + y, 0);
    return res.json({ ok: true, sent, of: targets.length });
  } catch (e) {
    console.error('notify failed', e?.message);
    return res.status(500).json({ error: 'Could not send notifications' });
  }
}
