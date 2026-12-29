#!/usr/bin/env bash
# For tests only: makes the app open the website from this machine (drive.mjs serves it) instead of the live one.
set -euo pipefail
cd "$(dirname "$0")/.."
sed -i.bak 's#https://mera-saathi.com#http://localhost:5180#' capacitor.config.json www/offline.html
npx cap sync "$1"
mv capacitor.config.json.bak capacitor.config.json
mv www/offline.html.bak www/offline.html
[ "$1" != android ] || sed -i 's#android:allowBackup#android:usesCleartextTraffic="true" android:allowBackup#' android/app/src/main/AndroidManifest.xml
