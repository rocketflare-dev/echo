/**
 * An Expo config plugin, run by `expo prebuild`. It signs a release with the key named in the four
 * `MOBILE_UPLOAD_*` Gradle properties, or with the debug key when none is set, and has every release
 * bundle its JavaScript again. Every build also gets
 * what a sign-in needs (`./main-activity.ts`).
 */
import { type ConfigPlugin, withAppBuildGradle, withMainActivity } from 'expo/config-plugins'
import { editBuildGradle } from './build-gradle.ts'
import { editMainActivity } from './main-activity.ts'

export const withReleaseBuild: ConfigPlugin = config =>
  withMainActivity(
    withAppBuildGradle(config, build => {
      build.modResults.contents = editBuildGradle(build.modResults.contents)
      return build
    }),
    build => {
      build.modResults.contents = editMainActivity(build.modResults.contents)
      return build
    }
  )

export { withVerifiedReturn } from './return-link.ts'
