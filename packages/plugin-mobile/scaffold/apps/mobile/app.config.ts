import { withReleaseBuild, withVerifiedReturn } from '@rocketflare/plugin-mobile/release-build'
import type { ExpoConfig } from 'expo/config'
import { ids, mobile } from './mobile.config.ts'

const { background } = mobile.colors
const verified = mobile.verifiedOrigins?.includes(mobile.origin)

const config: ExpoConfig = {
  name: mobile.name,
  slug: mobile.scheme,
  scheme: mobile.scheme,
  version: '0.1.0',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  android: {
    package: ids.android,
    versionCode: 1,
    adaptiveIcon: { foregroundImage: './assets/icon-foreground.png', backgroundColor: background },
    // The session cookie stays on the phone.
    allowBackup: false,
  },
  ios: { bundleIdentifier: ids.ios, buildNumber: '1' },
  // Read by `mobile doctor`.
  extra: { origin: mobile.origin },
  // The engine is a workspace package with copies of its own: build with this app's React and
  // native libraries, once each.
  experiments: { autolinkingModuleResolution: true },
  plugins: [
    'expo-router',
    'expo-web-browser',
    ['expo-secure-store', { faceIDPermission: 'Unlock the app' }],
    ['expo-local-authentication', { faceIDPermission: 'Unlock the app' }],
    ['expo-splash-screen', { image: './assets/icon-foreground.png', backgroundColor: background }],
    // Plain HTTP only for a build that points at a development server.
    [
      'expo-build-properties',
      {
        android: { usesCleartextTraffic: mobile.origin.startsWith('http:') },
        // The first iOS whose sign-in sheet can return to a verified link.
        ...(verified && { ios: { deploymentTarget: '17.4' } }),
      },
    ],
  ],
}

export default withReleaseBuild(withVerifiedReturn(config, mobile))
