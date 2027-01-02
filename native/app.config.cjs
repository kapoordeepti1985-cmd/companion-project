// The native Saathi app. SAATHI_API: another server than the live website, for tries on a test phone only.
const api = process.env.SAATHI_API || 'https://mera-saathi.com'
const STORE_VERSION = 41   // Google Play: every upload needs a higher number (the webview app before it ended at 36)
const store = process.env.SAATHI_STORE === '1'   // the app in the stores; otherwise "Saathi Native Test", which sits next to it
const { withAndroidManifest, withGradleProperties } = require('expo/config-plugins')
// a phone without a camera or GPS may install it too
const optional = (c) => withAndroidManifest(c, (m) => {
  const all = (m.modResults.manifest['uses-feature'] ||= [])
  for (const name of ['android.hardware.camera', 'android.hardware.camera.autofocus', 'android.hardware.location', 'android.hardware.location.gps', 'android.hardware.location.network']) {
    if (!all.some((f) => f.$['android:name'] === name)) all.push({ $: { 'android:name': name, 'android:required': 'false' } })
  }
  return m
})
// expo-camera without Google's barcode and document readers: they would send Google usage data. Works only while expo-camera is built
// from its source (package.json, expo.autolinking): the ready-made one has them inside. native.yml checks the result.
const plainCamera = (c) => withGradleProperties(c, (g) => {
  const key = 'expo.camera.document-scanner-enabled'
  g.modResults = [...g.modResults.filter((p) => p.key !== key), { type: 'property', key, value: 'false' }]
  return g
})
module.exports = {
  name: store ? 'Saathi' : 'Saathi Native Test',
  slug: 'saathi',
  scheme: store ? 'saathi' : 'saathi-native-test',
  version: '2.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  backgroundColor: '#ffffff',
  android: {
    package: store ? 'com.merasaathi.app' : 'com.merasaathi.app.nativetest',
    versionCode: store ? STORE_VERSION : Number(process.env.APP_BUILD || 1),
    adaptiveIcon: { foregroundImage: './assets/icon-front.png', backgroundColor: '#ffffff' },
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'VIBRATE', 'CAMERA', 'POST_NOTIFICATIONS'],
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.RECORD_AUDIO', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE',
      // never asked for: the phone's own photo picker gives only the chosen photo, and Google allows full-screen alerts only for calls and alarms
      'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO', 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED', 'android.permission.USE_FULL_SCREEN_INTENT', 'com.google.android.gms.permission.AD_ID'],
    allowBackup: false,
  },
  ios: { bundleIdentifier: store ? 'com.merasaathi.app' : 'com.merasaathi.app.nativetest', supportsTablet: false, config: { usesNonExemptEncryption: false } },
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    optional,
    plainCamera,
    'expo-router',
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 130, backgroundColor: '#ffffff' }],
    ['expo-location', { locationWhenInUsePermission: 'Saathi sends your location to our team only when you press SOS.' }],
    ['expo-image-picker', { cameraPermission: 'For your selfie check, your ID photos and photos of a visit.', photosPermission: 'To send a photo you choose.', microphonePermission: false }],
    // no microphone; see plainCamera above
    ['expo-camera', { cameraPermission: 'For your selfie check, your ID photos and photos of a visit.', microphonePermission: false, recordAudioAndroid: false, barcodeScannerEnabled: false }],
    ...(api.startsWith('http://') ? [['expo-build-properties', { android: { usesCleartextTraffic: true } }]] : []),
  ],
  extra: { api },
}
