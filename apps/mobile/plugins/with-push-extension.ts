/**
 * An Expo config plugin, run by `expo prebuild`: adds to the iPhone app the small extension that iOS starts for each
 * notification, which opens it and puts the words in (docs/app/notifications.md). Its code is in `modules/push/ios`,
 * `extension/` and `shared/`; what this writes in `ios/EchoPush` is made again each time.
 *
 * Android is untouched, and `fingerprint.config.js` leaves out what this adds to the config: installed Android apps
 * go on taking updates.
 */
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { ExpoConfig } from 'expo/config'
import {
  type ConfigPlugin,
  IOSConfig,
  withDangerousMod,
  withXcodeProject,
} from 'expo/config-plugins'

/** Its folder and its target in Xcode. Expo's servers sign it by this name. */
const TARGET = 'EchoPush'
const DEPLOYMENT = '17.4'
const SOURCES = ['modules/push/ios/shared', 'modules/push/ios/extension']
/** The keychain group the app and the extension share. Xcode puts the team's prefix in. */
const shared = (app: string) => `$(AppIdentifierPrefix)${app}.shared`

const swiftFiles = (root: string) =>
  SOURCES.flatMap(folder =>
    readdirSync(path.join(root, folder))
      .filter(name => name.endsWith('.swift'))
      .map(name => path.join(root, folder, name))
  )

const plist = (entries: string) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${entries}
</dict>
</plist>
`
const entry = (key: string, value: string) => `  <key>${key}</key>\n  <string>${value}</string>`

const infoPlist = (app: string, { version = '1.0.0', ios }: ExpoConfig) =>
  plist(
    [
      entry('CFBundleDevelopmentRegion', 'en'),
      entry('CFBundleDisplayName', 'Echo'),
      entry('CFBundleExecutable', '$(EXECUTABLE_NAME)'),
      entry('CFBundleIdentifier', '$(PRODUCT_BUNDLE_IDENTIFIER)'),
      entry('CFBundleInfoDictionaryVersion', '6.0'),
      entry('CFBundleName', '$(PRODUCT_NAME)'),
      entry('CFBundlePackageType', '$(PRODUCT_BUNDLE_PACKAGE_TYPE)'),
      // Apple wants the app's own. Expo's servers count the second in both.
      entry('CFBundleShortVersionString', version),
      entry('CFBundleVersion', ios?.buildNumber ?? '1'),
      entry('PushKeychainGroup', shared(app)),
      `  <key>NSExtension</key>
  <dict>
    <key>NSExtensionPointIdentifier</key>
    <string>com.apple.usernotifications.service</string>
    <key>NSExtensionPrincipalClass</key>
    <string>$(PRODUCT_MODULE_NAME).NotificationService</string>
  </dict>`,
    ].join('\n')
  )

const entitlements = (app: string) =>
  plist(`  <key>keychain-access-groups</key>
  <array>
    <string>${shared(app)}</string>
  </array>`)

const withFiles: ConfigPlugin<string> = (config, app) =>
  withDangerousMod(config, [
    'ios',
    mod => {
      const { projectRoot, platformProjectRoot } = mod.modRequest
      const folder = path.join(platformProjectRoot, TARGET)
      rmSync(folder, { recursive: true, force: true })
      mkdirSync(folder, { recursive: true })
      for (const file of swiftFiles(projectRoot))
        copyFileSync(file, path.join(folder, path.basename(file)))
      writeFileSync(path.join(folder, 'Info.plist'), infoPlist(app, mod))
      writeFileSync(path.join(folder, `${TARGET}.entitlements`), entitlements(app))
      return mod
    },
  ])

const withTarget: ConfigPlugin<{ app: string; team?: string }> = (config, { app, team }) =>
  withXcodeProject(config, mod => {
    const project = mod.modResults
    if (project.pbxTargetByName(TARGET)) return mod
    const files = swiftFiles(mod.modRequest.projectRoot).map(file => path.basename(file))

    // `addTarget` has the app wait for the extension only where these are there already.
    const { objects } = project.hash.project
    objects.PBXTargetDependency ??= {}
    objects.PBXContainerItemProxy ??= {}

    const target = project.addTarget(TARGET, 'app_extension', TARGET, `${app}.push`)
    const group = project.addPbxGroup(
      [...files, 'Info.plist', `${TARGET}.entitlements`],
      TARGET,
      TARGET
    )
    project.addToPbxGroup(group.uuid, project.getFirstProject().firstProject.mainGroup)
    project.addBuildPhase(files, 'PBXSourcesBuildPhase', 'Sources', target.uuid)
    project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', target.uuid)
    project.addBuildPhase([], 'PBXResourcesBuildPhase', 'Resources', target.uuid)

    const list = target.pbxNativeTarget.buildConfigurationList
    for (const [, { buildSettings }] of IOSConfig.XcodeUtils.getBuildConfigurationsForListId(
      project,
      list
    ))
      Object.assign(buildSettings, {
        CODE_SIGN_ENTITLEMENTS: `${TARGET}/${TARGET}.entitlements`,
        CODE_SIGN_STYLE: 'Automatic',
        ...(team && { DEVELOPMENT_TEAM: team }),
        GENERATE_INFOPLIST_FILE: 'NO',
        INFOPLIST_FILE: `${TARGET}/Info.plist`,
        IPHONEOS_DEPLOYMENT_TARGET: DEPLOYMENT,
        PRODUCT_BUNDLE_IDENTIFIER: `${app}.push`,
        SWIFT_VERSION: '5.0',
        TARGETED_DEVICE_FAMILY: '"1"',
      })
    return mod
  })

export function withPushExtension(config: ExpoConfig): ExpoConfig {
  const app = config.ios?.bundleIdentifier
  if (!app) throw new Error('ios.bundleIdentifier is not set')
  const groups = [shared(app)]
  const withAccess: ExpoConfig = {
    ...config,
    ios: {
      ...config.ios,
      entitlements: {
        ...config.ios?.entitlements,
        'aps-environment': 'production',
        // The app's own first: what it writes naming no group, such as the session, goes there and stays its alone.
        'keychain-access-groups': [`$(AppIdentifierPrefix)${app}`, ...groups],
      },
      infoPlist: { ...config.ios?.infoPlist, PushKeychainGroup: shared(app) },
    },
    extra: {
      ...config.extra,
      eas: {
        ...config.extra?.eas,
        // Expo's servers sign each target, and have to know of it before the project is made.
        build: {
          experimental: {
            ios: {
              appExtensions: [
                {
                  targetName: TARGET,
                  bundleIdentifier: `${app}.push`,
                  entitlements: { 'keychain-access-groups': groups },
                },
              ],
            },
          },
        },
      },
    },
  }
  return withTarget(withFiles(withAccess, app), { app, team: config.ios?.appleTeamId })
}
