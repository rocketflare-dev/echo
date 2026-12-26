import { describe, expect, it } from 'vitest'
import { editBuildGradle } from '../../src/expo/build-gradle'
import { editMainActivity } from '../../src/expo/main-activity'

const template = `android {
    signingConfigs {
        debug {
            storeFile file('debug.keystore')
        }
    }
    buildTypes {
        debug {
            signingConfig signingConfigs.debug
        }
        release {
            signingConfig signingConfigs.debug
        }
    }
}
`

describe('the release build', () => {
  it('changes the release build and leaves the debug build', () => {
    const [debug, release] =
      editBuildGradle(template).split('buildTypes {')[1]?.split('release {') ?? []
    expect(debug).toContain('signingConfig signingConfigs.debug')
    expect(release).toContain('signingConfig mobileUploadSet ? signingConfigs.upload')
  })

  it('edits once, however often prebuild runs', () => {
    expect(editBuildGradle(editBuildGradle(template))).toBe(editBuildGradle(template))
  })

  it('stops when the template has changed', () => {
    expect(() => editBuildGradle(template.replaceAll('signingConfig ', 'signWith '))).toThrow(
      'release-build'
    )
  })
})

describe('the main activity', () => {
  const activity = 'class MainActivity : ReactActivity() {\n  override fun onCreate() {}\n}\n'

  it('keeps the latest link and closes a tab left behind, once', () => {
    const edited = editMainActivity(activity)
    expect(edited).toContain('setIntent(intent)')
    expect(edited).toContain('finishAndRemoveTask()')
    expect(editMainActivity(edited)).toBe(edited)
  })

  it('stops when the template has changed, or has one of its own', () => {
    const own = activity.replace('onCreate()', 'onNewIntent(intent: Intent)')
    for (const other of ['class Main {}', own]) {
      expect(() => editMainActivity(other)).toThrow('main-activity')
    }
  })
})
