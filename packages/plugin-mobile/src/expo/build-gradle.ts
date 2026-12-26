/**
 * What a release build of a phone app needs in Expo's `build.gradle`. No import, so that an app
 * outside this package's workspace can use it too.
 */

const SETUP = `
def mobileUpload = ['STORE_FILE', 'STORE_PASSWORD', 'KEY_ALIAS', 'KEY_PASSWORD'].collectEntries {
    [it, findProperty("MOBILE_UPLOAD_$it")]
}
def mobileUploadMissing = mobileUpload.findAll { !it.value }.keySet().collect { "MOBILE_UPLOAD_$it" }
def mobileUploadSet = mobileUploadMissing.isEmpty()

gradle.taskGraph.whenReady { graph ->
    if (!['packageRelease', 'editBuildGradleBundle'].any { graph.hasTask("\${project.path}:$it") }) return
    if (mobileUploadSet) {
        logger.lifecycle('Release signed with the upload key.')
    } else if (mobileUploadMissing.size() < 4) {
        throw new GradleException("Release signing is half set up. Not set: \${mobileUploadMissing.join(', ')}")
    } else {
        logger.warn('Release signed with the DEBUG key: for testing only, no store takes it. Set MOBILE_UPLOAD_* in ~/.gradle/gradle.properties.')
    }
}

// Gradle watches apps/mobile only: without this, a change in packages/ ships the old JavaScript.
tasks.matching { it.name ==~ /createBundle.*JsAndAssets/ }.configureEach {
    outputs.upToDateWhen { false }
    outputs.doNotCacheIf('it reads other workspace packages') { true }
}

`

const UPLOAD = `
        upload {
            if (mobileUploadSet) {
                storeFile file(mobileUpload.STORE_FILE)
                storePassword mobileUpload.STORE_PASSWORD
                keyAlias mobileUpload.KEY_ALIAS
                keyPassword mobileUpload.KEY_PASSWORD
            }
        }`

/** Throws when Expo's template no longer has the lines it edits: a silent miss ships a debug key. */
export function editBuildGradle(gradle: string): string {
  if (gradle.includes('mobileUploadSet')) return gradle
  const edit = (source: string, find: RegExp, to: (match: string) => string) => {
    if (!find.test(source)) throw new Error(`release-build: build.gradle has no ${find}`)
    return source.replace(find, to)
  }
  let out = edit(gradle, /^android \{/m, match => SETUP + match)
  out = edit(out, /signingConfigs \{/, match => match + UPLOAD)
  return edit(
    out,
    /(buildTypes \{[\s\S]*?\brelease \{[\s\S]*?signingConfig )signingConfigs\.debug/,
    match =>
      match.replace(
        /signingConfigs\.debug$/,
        'mobileUploadSet ? signingConfigs.upload : signingConfigs.debug'
      )
  )
}
