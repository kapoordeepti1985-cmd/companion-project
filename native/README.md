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
| `test/` | `npm test`, and the run through the app on an Android emulator (`drive.mjs`) |

It is for helpers only, like the website today. What is not in it yet, and opens on the website: ID and PAN, photo and selfie check,
chats, contact. Not in it at all yet: alerts while the app is closed (they need Firebase, as in `app/`), photos of a visit, regular
visits, wallet and online payment.

## Working on it

```bash
cd native && npm ci
npm test                         # also: does every text have its Hindi?
npx expo export -p web           # a quick look in a browser, with the services running (README at the top, "Run it on your computer"):
node test/server.mjs             # http://localhost:8090
```

Without access to Expo's own servers, set `EXPO_OFFLINE=1`. `android/` and `ios/` are made by `npx expo prebuild` and aren't kept in git:
settings belong in `app.config.cjs`.

GitHub (`.github/workflows/native.yml`) builds the Android app to try at each push that changes this folder, runs a helper's whole day
on an emulator with a test copy of the services, and puts both the app and the pictures in Releases → "Saathi native test app". That
app talks to the **live** website, so what people do in it is real.
