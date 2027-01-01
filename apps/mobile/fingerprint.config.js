/**
 * What decides whether an app on a phone can take an update sent over the air: its native code, and not the
 * version's number, which would leave every phone behind each time it was raised.
 * @type {import('expo/fingerprint').Config}
 */
module.exports = {
  sourceSkips: ['ExpoConfigVersions', 'PackageJsonAndroidAndIosScriptsIfNotContainRun'],
  /**
   * What is for an iPhone alone. Expo compares the whole config for Android too: with these in it, the Android apps from
   * before them would take no more updates. The notification extension is told by its code, in `modules/push/ios`.
   */
  fileHookTransform(source, chunk) {
    if (source.type !== 'contents' || source.id !== 'expoConfig' || !chunk) return chunk
    const config = JSON.parse(chunk.toString())
    delete config.ios?.appleTeamId
    delete config.ios?.config
    delete config.ios?.entitlements
    delete config.ios?.infoPlist
    delete config.extra?.eas?.build
    for (const plugin of config.plugins ?? [])
      if (plugin[0] === 'expo-image-picker') plugin[1].photosPermission = false
    return JSON.stringify(config)
  },
}
