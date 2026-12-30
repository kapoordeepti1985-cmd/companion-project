# The Saathi app (Android and iPhone)

One app project for both phones, made with [Capacitor](https://capacitorjs.com). The app shows the live website, https://mera-saathi.com, so:

* **A change to the website is in both apps as soon as it is live.** There is nothing to build and no store to wait for.
* Only a change in this folder (icon, name, permissions, a new phone feature) needs a new version in both stores.

What is different inside the app is in `web/shared/native.js` and `web/shared/app.css` (Android's back button, sharing, photos full screen, the notch) and `web/companion/src/helpers/AppTabs.jsx` (the buttons at the bottom). When a page's address changes, change it in `AppTabs.jsx` and `app.css` too.

| File | What it is |
|---|---|
| `capacitor.config.json` | name, app id (`com.merasaathi.app`, can never change once the app is in a store), website address |
| `www/offline.html` | shown when there is no connection |
| `android/`, `ios/` | the two phone projects |
| `icons/make.mjs` | draws every icon from the website's logo: `npm run icons` |
| `test/drive.mjs` | uses the app on an emulator and takes pictures |

## Builds

GitHub builds and tries both apps when something here changes (`.github/workflows/app.yml`; also Actions → Phone app → Run workflow). Under the finished run:

* `android-app` → `saathi-test.apk`: "Saathi Test", to install on any Android phone. It sits next to the real app. Its key is public, so never send customers this one.
* `android-app` → `saathi-store-unsigned.aab`: the file for the Play Store, before signing (below).
* `android-…-pictures`, `iphone-pictures`: what the phones showed.

The newest `saathi-test.apk` is also under [Releases → Saathi test app](../../../releases/tag/app-test), which opens on a phone without signing in to GitHub.

Building by hand needs Node 22+, Java 21 and the Android SDK (or a Mac with Xcode 26): `npm ci && npx cap sync`, then `cd android && ./gradlew assembleDebug`, or open `ios/App/App.xcodeproj`. Capacitor 9 needs Xcode 27, which GitHub's Macs don't have yet; that is why this is version 8 (supported until May 2027).

## The Android store key

Made once and kept outside this public repository and outside GitHub. Google keeps the key that phones check (Play App Signing); ours only proves that an upload comes from us, so Google can replace it if it is ever lost. To sign a new version:

```bash
jarsigner -keystore saathi-upload.jks -signedjar saathi-play-store.aab saathi-store-unsigned.aab saathi
```

## Alerts for new requests

When the app is closed, a request rings for 30 seconds like a ride on a driver's phone: `AlertService.java` shows it, `JobAlerts.java` is what the website switches on, `services/common/push.py` sends it. It needs a free Firebase project: its four public values go in `android/app/src/main/res/values/firebase.xml`, its key file in the server's `.env` (`FCM_SERVICE_ACCOUNT`). While they are empty the app says that alerts come later.

## Still to do before the stores

* Payments: Razorpay's own phone kit instead of its web page. Razorpay doesn't recommend the web page inside an app: bank pages that open in a new window can fail there. Needs the Razorpay test keys.
* Alerts on the iPhone: the Apple account, its push key in the same Firebase project, and an iPhone version of `JobAlerts`.
* iPhone: signing and uploading, once the Apple Developer account exists.

