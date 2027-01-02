# The native Saathi app (Android and iPhone)

Real phone screens, made with React Native (Expo SDK 58). One code base for both phones. It uses the same accounts and the same
services as the website, through the same addresses; nothing on the server is special for it.

The app in the stores today is the one in `app/`, which shows the website. This one replaces it later, as an update with the same
app id (`com.merasaathi.app`, `SAATHI_STORE=1`), signed with the same upload key and with a higher version number. Until then it is
"Saathi Native Test", which sits next to it.

**A change to the website is not in this app by itself.** A changed screen has to be changed here too and sent to the stores. Shared
with the website: the Hindi dictionary and how dates and prices are written (`web/shared/i18n`, `web/shared/format.js`).

| Folder | What is in it |
|---|---|
| `src/app/` | the screens; the file name is the address (expo-router) |
| `src/ui/` | the parts of a screen: buttons, fields, lists, the request over the whole screen |
| `src/lib/` | the services (`api.js`), requests near the helper (`board.js`), Hindi (`i18n.js`, `hi-native.js`) |
| `modules/` | our own Android code: alerts and the ring |
| `test/` | `npm test`, and the run through the app on an Android emulator (`drive.mjs`) |

It is for helpers and customers: the account decides which side opens (`src/app/(tabs)/` for helpers, `src/app/home/` for customers,
guards in `src/app/_layout.jsx`). A visitor can fill in a booking (`src/app/book/`) and is asked for the email code only at the end.
While the website is only hiring helpers, customers see "Booking opens soon" instead. **Nothing in it opens the website** (a test checks
this). Not in it yet: an iPhone that was tried, and paying online: with that switch on, a booking can only use money already in the wallet.

- **Alerts while the app is closed** (Android): `modules/job-alerts`, the same as in `app/`: Firebase, one channel that rings and one
  that doesn't. The values in its `firebase.xml` are public ones. An iPhone needs Apple's account first.
- **Aadhaar**: the helper covers the first 8 digits on the phone (`src/ui/Photo.jsx`). Only the covered picture is sent; the emulator
  run checks the picture the server got.
- **The camera** (`src/ui/GuidedCamera.jsx`) has the website's oval and card frame and looks at each photo with the website's own
  checks (`web/companion/src/camera/look.js`), on the phone. Hints while you aim are only on the website. Photos of a visit use the phone's camera app.
  Google's barcode and document readers are left out of it (`plainCamera` in `app.config.cjs`): they would change the answers under Data safety.
- **Privacy policy and terms** are the website's own text (`web/companion/src/site.js`), packed into the app. After a change there,
  the app needs an update too.

## Working on it

```bash
cd native && npm ci
npm test                         # also: does every text have its Hindi?
npx expo export -p web           # a quick look in a browser, with the services running (README at the top, "Run it on your computer"):
node test/server.mjs             # http://localhost:8090
```

Without access to Expo's own servers, set `EXPO_OFFLINE=1`. `android/` and `ios/` are made by `npx expo prebuild` and aren't kept in git:
settings belong in `app.config.cjs`.

On an iPhone: `.github/workflows/native-iphone.yml` builds the same app for a simulated iPhone and books a service on it (`test/iphone.mjs`).
On a real iPhone it needs the Apple account, for signing and for alerts.

GitHub (`.github/workflows/native.yml`) builds the Android app to try at each push that changes this folder, runs a helper's whole day and a customer's whole booking
on an emulator with a test copy of the services, and puts both the app and the pictures in Releases → "Saathi native test app". That
app talks to the **live** website, so what people do in it is real.

## Google Play

The same GitHub run builds the store version: `saathi-store-unsigned.aab` in Releases → "Saathi native test app", with the app id
`com.merasaathi.app` and the name "Saathi". Before each upload raise `STORE_VERSION` in `app.config.cjs`, then sign the file outside GitHub
with the upload key, which is never in this repository:

```bash
jarsigner -keystore saathi-upload.jks -signedjar saathi-play-store-41.aab saathi-store-unsigned.aab saathi
```

It replaces the earlier app, which showed the website (branch `phone-app`, last version 36). `.github/workflows/native-update.yml` installs
that one on an emulator, signs in, updates it to this one and looks whether it still opens and who is signed in.
