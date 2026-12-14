# YLC FWD Pocket on Firebase

The app runs on Vercel and keeps its shared data in Firebase:

| What | Where |
| --- | --- |
| Participant sign-in (automatic, no form) | Firebase Authentication, Anonymous |
| Organiser sign-in | Firebase Authentication, Email/Password + `organisers` collection |
| Alerts, replies, help requests, SAP reports, programme interest, schedule, Dreams Got Wings pairing | Cloud Firestore |
| Diary backups | Cloud Firestore, encrypted on the phone first (nobody else can read them) |
| Alerts when the app is closed | Firebase Cloud Messaging, sent by `api/notify.js` on Vercel |

## One-time setup (about 10 minutes)

1. **Create the project** at console.firebase.google.com (free Spark plan is enough).
2. **Authentication → Sign-in method:** turn on **Anonymous** and **Email/Password**.
3. **Firestore Database → Create database:** production mode, location `asia-south1` (Mumbai).
4. **Firestore → Rules:** replace everything with the contents of `firestore.rules` and click Publish.
5. **Project settings → Your apps → Web app:** register an app, copy the `firebaseConfig` object into `firebase-config.js` as `window.FIREBASE_CONFIG = { ... }`.
6. **Project settings → Cloud Messaging → Web Push certificates → Generate key pair:** put the public key in `firebase-config.js` as `window.FCM_VAPID_KEY`.
7. **Alerts with the app closed need no key file.** `api/notify.js` uses Workload Identity Federation: Google Cloud → IAM → Workload Identity Federation has a pool `vercel` with an OIDC provider `vercel` (issuer `https://oidc.vercel.com/mir-muhammad-alis-projects`, audience `https://vercel.com/mir-muhammad-alis-projects`, condition `assertion.project == 'ylc-fwd-pocket'`), and that pool may act as `firebase-adminsdk-fbsvc@ylc-fwd-pocket.iam.gserviceaccount.com`. Check it with `GET /api/notify?check=1`. If you move to another Vercel team, update the issuer and audience.
8. **Organisers:** for each organiser
   - Authentication → Users → Add user (email + password).
   - Firestore → Start collection `organisers` → document ID = their email in lowercase (for example `amna@sol.edu.pk`), any field such as `name`.
9. **Authentication → Settings → Authorized domains:** add `ylc-fwd-pocket.vercel.app` (and the SoL domain when it's ready).

## Testing locally
`npx firebase emulators:start --project demo-ylc --only firestore,auth`, then serve this folder on `localhost`. With no config set, the app connects to the emulators automatically.

## Android app (Capacitor)
`mobile/` wraps the live site in a native Android app (package `pk.edu.sol.ylcpocket`) with native push and vibration.
GitHub Actions (`.github/workflows/android.yml`) builds a test APK on every change to `mobile/` (Actions tab → latest run → Artifacts).
Test APKs are signed with a shared debug key so new versions install over old ones.

For the Play Store, create an upload key once (keep a backup; every future update, including a Flutter rebuild, must use it):
`keytool -genkeypair -keystore upload.jks -alias upload -keyalg RSA -keysize 2048 -validity 10000`
then add these GitHub repository secrets: `ANDROID_KEYSTORE_BASE64` (the file, base64-encoded), `ANDROID_KEYSTORE_PASSWORD`,
`ANDROID_KEY_ALIAS` (`upload`) and `ANDROID_KEY_PASSWORD`. The workflow then also produces `YLC-Pocket-PlayStore.aab`.
