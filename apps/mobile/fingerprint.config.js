/**
 * What decides whether an app on a phone can take an update sent over the air: its native code, and not the
 * version's number, which would leave every phone behind each time it was raised.
 * @type {import('expo/fingerprint').Config}
 */
module.exports = {
  sourceSkips: ['ExpoConfigVersions', 'PackageJsonAndroidAndIosScriptsIfNotContainRun'],
}
