// The native Saathi app. SAATHI_API: another server than the live website, for tries on a test phone only.
const api = process.env.SAATHI_API || 'https://mera-saathi.com'
const store = process.env.SAATHI_STORE === '1'   // the app in the stores; otherwise "Saathi Native Test", which sits next to it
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
    versionCode: Number(process.env.APP_BUILD || 1),
    adaptiveIcon: { foregroundImage: './assets/icon-front.png', backgroundColor: '#ffffff' },
    permissions: ['ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'VIBRATE', 'CAMERA', 'POST_NOTIFICATIONS'],
    blockedPermissions: ['android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.RECORD_AUDIO', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE'],
    allowBackup: false,
  },
  ios: { bundleIdentifier: store ? 'com.merasaathi.app' : 'com.merasaathi.app.nativetest', supportsTablet: false, config: { usesNonExemptEncryption: false } },
  web: { bundler: 'metro', output: 'single' },
  plugins: [
    'expo-router',
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 130, backgroundColor: '#ffffff' }],
    ['expo-location', { locationWhenInUsePermission: 'Saathi sends your location to our team only when you press SOS.' }],
    ['expo-image-picker', { cameraPermission: 'For your selfie check, your ID photos and photos of a visit.', photosPermission: 'To send a photo you choose.', microphonePermission: false }],
    ...(api.startsWith('http://') ? [['expo-build-properties', { android: { usesCleartextTraffic: true } }]] : []),
  ],
  extra: { api },
}
