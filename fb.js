// YLC FWD Pocket – Firebase data layer. Everything the app shares between phones goes through here.
import * as F from './vendor/firebase.js';

const local = ['localhost', '127.0.0.1'].includes(location.hostname);
let cfg = window.FIREBASE_CONFIG;
const emulate = !cfg && local;
if (emulate) cfg = { apiKey: 'demo-key', authDomain: 'localhost', projectId: 'demo-ylc', appId: 'demo-app', messagingSenderId: '0' };

if (!cfg) {
  window.__fbReject(new Error('Firebase is not configured yet'));
} else {
  const app = F.initializeApp(cfg);
  const auth = F.getAuth(app);
  let db;
  try { db = F.initializeFirestore(app, { localCache: F.persistentLocalCache({ tabManager: F.persistentMultipleTabManager() }) }); }
  catch (e) { db = F.initializeFirestore(app, {}); }
  if (emulate) { F.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); F.connectFirestoreEmulator(db, '127.0.0.1', 8080); }

  const C = n => F.collection(db, n), D = (...p) => F.doc(db, ...p);
  const rows = s => s.docs.map(d => ({ id: d.id, ...d.data() }));
  const me = () => auth.currentUser;
  const ready = new Promise(res => {
    F.onAuthStateChanged(auth, u => { if (u) res(u); else F.signInAnonymously(auth).catch(() => {}); });
  });
  const rid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  let orgCache = null;

  const FB = {
    ready, emulate,
    uid: () => me() && me().uid,
    // organisers sign in with email and password; access comes from the organisers collection
    async isOrg() {
      await ready; const u = me();
      if (!u || !u.email) return false;
      if (orgCache && orgCache.email === u.email) return orgCache.ok;
      const ok = (await F.getDoc(D('organisers', u.email.toLowerCase()))).exists();
      orgCache = { email: u.email, ok }; return ok;
    },
    async orgSignIn(email, pw) { await F.signInWithEmailAndPassword(auth, email.trim(), pw); orgCache = null; return FB.isOrg(); },
    async orgSignOut() { orgCache = null; await F.signOut(auth); await F.signInAnonymously(auth); },
    orgEmail: () => me() && me().email,
    idToken: () => me() ? me().getIdToken() : null,

    // alerts
    onAlerts(cb) { return F.onSnapshot(F.query(C('alerts'), F.orderBy('at', 'desc'), F.limit(40)), s => cb(rows(s)), () => cb(null)); },
    newId: () => rid(),
    async sendAlert(a, id) { await ready; id = id || rid(); await F.setDoc(D('alerts', id), { ...a, id, at: Date.now() }); return id; },
    async ack(alertId, status, name, role) { await ready; await F.setDoc(D('alerts', alertId, 'acks', me().uid), { status, name, role, at: Date.now() }); },
    async acksFor(ids) { const out = {}; await Promise.all(ids.map(async id => { out[id] = rows(await F.getDocs(C(`alerts/${id}/acks`))); })); return out; },

    // help requests
    async addHelp(h) { await ready; const id = rid(); await F.setDoc(D('help', id), { ...h, id, uid: me().uid, at: Date.now() }); return id; },
    async myHelp() { await ready; return rows(await F.getDocs(F.query(C('help'), F.where('uid', '==', me().uid)))).sort((a, b) => b.at - a.at); },
    async listHelp() { return rows(await F.getDocs(F.query(C('help'), F.orderBy('at', 'desc'), F.limit(60)))); },
    onHelp(cb) { return F.onSnapshot(F.query(C('help'), F.orderBy('at', 'desc'), F.limit(60)), s => cb(rows(s)), () => cb(null)); },
    async setHelpStatus(id, status, by) { await F.updateDoc(D('help', id), { status, statusBy: by, statusAt: Date.now() }); },

    // SAP reports
    async addReport(r) { await ready; const receipt = 'SAP-' + rid().toUpperCase(); const at = Date.now(); await F.setDoc(D('reports', receipt), { ...r, receipt, uid: me().uid, at }); return { receipt, at }; },
    async listReports() { return rows(await F.getDocs(F.query(C('reports'), F.orderBy('at', 'desc'), F.limit(2000)))); },

    // programme interest
    async setInterest(e) { await ready; await F.setDoc(D('interest', me().uid), { ...e, uid: me().uid, at: Date.now() }); },
    async listInterest() { return rows(await F.getDocs(F.query(C('interest'), F.orderBy('at', 'desc'), F.limit(3000)))); },

    // live schedule
    onSchedule(cb) { return F.onSnapshot(D('schedule', 'current'), s => cb(s.exists() ? s.data() : null), () => {}); },
    async saveSchedule(day, sessions, by) {
      const ref = D('schedule', 'current'); const cur = (await F.getDoc(ref)).data() || { days: {} };
      cur.days = { ...(cur.days || {}), [day]: sessions }; cur.at = Date.now(); cur.by = by || '';
      await F.setDoc(ref, cur); return cur;
    },

    // Dreams Got Wings on two phones
    async openPair(dream, name) {
      await ready;
      for (let t = 0; t < 10; t++) {
        const code = String(1000 + Math.floor(Math.random() * 9000)); const ref = D('pairs', code);
        if ((await F.getDoc(ref)).exists()) continue;
        await F.setDoc(ref, { dream, name, at: Date.now() }); return code;
      }
      throw new Error('No free code');
    },
    async getPair(code) { await ready; const s = await F.getDoc(D('pairs', code)); if (!s.exists()) { const e = new Error('Code not found'); e.status = 404; throw e; } return s.data(); },
    onPair(code, cb) { return F.onSnapshot(D('pairs', code), s => s.exists() && cb(s.data())); },
    async offerPair(code, offer) { await ready; await F.updateDoc(D('pairs', code), { offer: { ...offer, at: Date.now() } }); },

    // encrypted diary backup (the key never leaves the phone)
    async saveDiary(dev, iv, data) { await ready; await F.setDoc(D('diaries', dev), { iv, data, at: Date.now() }); },
    async getDiary(dev) { await ready; const s = await F.getDoc(D('diaries', dev)); return s.exists() ? s.data() : null; },

    // notifications when the app is closed
    async saveToken(token, role, platform) { await ready; await F.setDoc(D('pushTokens', me().uid), { token, role: role || '', platform: platform || 'web', at: Date.now() }); },
    async enablePush(role) {
      if (!(await F.isSupported())) throw new Error('unsupported');
      const reg = await navigator.serviceWorker.ready;
      const token = await F.getToken(F.getMessaging(app), { vapidKey: window.FCM_VAPID_KEY, serviceWorkerRegistration: reg });
      await ready; await F.setDoc(D('pushTokens', me().uid), { token, role: role || '', at: Date.now() });
      return true;
    }
  };
  window.FB = FB;
  window.__fbResolve(FB);
}
