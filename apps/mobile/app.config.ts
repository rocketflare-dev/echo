import { withReleaseBuild, withVerifiedReturn } from '@rocketflare/plugin-mobile/release-build'
import type { ExpoConfig } from 'expo/config'
import { ids, mobile } from './mobile.config.ts'
import { withPushExtension } from './plugins/with-push-extension.ts'

/** Behind the icon, on the home screen and while the app opens: the olive of the app's top bar. */
const iconBackground = '#32371a'
/** The project on expo.dev that builds it: docs/app/mobile.md. */
const projectId = 'e8e17133-7c63-41d3-8074-4f724a136b2e'
const verified = mobile.verifiedOrigins?.includes(mobile.origin)

const config: ExpoConfig = {
  name: mobile.name,
  slug: mobile.scheme,
  scheme: mobile.scheme,
  version: '0.11.0',
  // An update sent over the air reaches only the apps built from the same native code: docs/app/mobile.md.
  runtimeVersion: { policy: 'fingerprint' },
  updates: { url: `https://u.expo.dev/${projectId}` },
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: ids.android,
    // Google's address for this app's notifications. It holds no secret: docs/app/notifications.md.
    googleServicesFile: './google-services.json',
    versionCode: 13,
    adaptiveIcon: {
      foregroundImage: './assets/icon-foreground.png',
      backgroundColor: iconBackground,
    },
    // The session cookie stays on the phone.
    allowBackup: false,
    // Libraries ask for these; pictures and files are chosen in Android's own screens, which need none.
    blockedPermissions: [
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES',
      // The development menu's.
      'android.permission.SYSTEM_ALERT_WINDOW',
    ],
  },
  ios: {
    bundleIdentifier: ids.ios,
    buildNumber: '1',
    appleTeamId: ids.appleTeam,
    // What is saved on the phone is encrypted by iOS's own code, which Apple does not ask about.
    config: { usesNonExemptEncryption: false },
  },
  owner: 'rocketflare',
  extra: {
    // Read by `mobile doctor`.
    origin: mobile.origin,
    eas: { projectId },
  },
  // The engine is a workspace package with copies of its own: build with this app's React and
  // native libraries, once each.
  experiments: { autolinkingModuleResolution: true },
  plugins: [
    'expo-router',
    'expo-web-browser',
    ['expo-secure-store', { faceIDPermission: 'Unlock the app' }],
    ['expo-local-authentication', { faceIDPermission: 'Unlock the app' }],
    [
      'expo-splash-screen',
      { image: './assets/icon-foreground.png', backgroundColor: iconBackground },
    ],
    // The camera is asked for when somebody first takes a photo. Nothing records sound.
    [
      'expo-image-picker',
      {
        cameraPermission: 'Take a photo to send',
        microphonePermission: false,
        // Never asked: the iPhone's own picker needs no leave. Apple refuses an app that could ask and says no reason.
        photosPermission: 'Choose pictures to send',
      },
    ],
    // Plain HTTP only for a build that points at a development server.
    [
      'expo-build-properties',
      {
        android: {
          usesCleartextTraffic: mobile.origin.startsWith('http:'),
          // The small copy of a moving GIF is one.
          webpAnimated: true,
        },
        // The first iOS whose sign-in sheet can return to a verified link.
        ...(verified && { ios: { deploymentTarget: '17.4' } }),
      },
    ],
  ],
}

export default withPushExtension(withReleaseBuild(withVerifiedReturn(config, mobile)))
