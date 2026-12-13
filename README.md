# YLC FWD Pocket

Phone-first companion app for the 25th Young Leaders Conference (School of Leadership).
Static web app (installable from the home screen) on Vercel, with Firebase for shared data. See `FIREBASE_SETUP.md`.

- `index.html`, `data.js`: the app and its content (agenda, guidebook map, diary writing areas)
- `fb.js`, `vendor/firebase.js`, `firebase-config.js`: Firebase data layer
- `firestore.rules`: who can read and write what
- `api/notify.js`: sends closed-app alerts through Firebase Cloud Messaging
- `sw.js`: offline support and notifications
