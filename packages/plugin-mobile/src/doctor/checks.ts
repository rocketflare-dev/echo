/**
 * What has to be right before a build is started. Pure: `./facts.ts` reads the machine, so a test
 * needs neither an Android SDK nor an app. The versions come first because a wrong one costs a whole
 * native build and then surfaces as a C++ error.
 */
import semver from 'semver'
import { idProblems, type LinkIds } from './links'
import { type Found, importerState, type Lockfile, reachable } from './lockfile'

/** The workspace package the native app is. */
export const APP = 'apps/mobile'

/** The Gradle properties a release is signed with. */
export const SIGNING_PROPERTIES = [
  'MOBILE_UPLOAD_STORE_FILE',
  'MOBILE_UPLOAD_STORE_PASSWORD',
  'MOBILE_UPLOAD_KEY_ALIAS',
  'MOBILE_UPLOAD_KEY_PASSWORD',
] as const

export interface Facts {
  /** `apps/mobile/package.json`; null when there is none. */
  manifest: {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
  } | null
  lockfile: Lockfile | null
  /** The kit this app is on, and the range the plugin's `plugin.json` asks for. */
  kit: { version: string | null; wants: string | null }
  /** pnpm's own copy of the lockfile it last installed from. */
  installed: Lockfile | null
  /** `expo/bundledNativeModules.json` of the installed Expo. */
  expoList: Record<string, string> | null
  node: { version: string; wants: { by: string; range: string }[] }
  java: { version: string | null; from: 'JAVA_HOME' | 'PATH' }
  android: {
    home: 'unset' | 'missing' | 'ok'
    platforms: string[]
    buildTools: string[]
    /** From the installed React Native's version catalogue. */
    wants: { compileSdk: string; buildTools: string } | null
  }
  /** The app's config as Expo resolves it, or why Expo could not. */
  config: { value: ExpoConfig } | { error: string }
  /** The scheme the server signs people in to, and the one the app returns to. */
  schemes: { server: string; app: string } | { error: string }
  /** What the verified return link rests on; null when the app's files do not load. */
  links: {
    verifiedOrigins: string[]
    origin: string
    ids: LinkIds
    /** The files `mobile links` would write otherwise than they are. */
    stale: string[]
  } | null
  /** The images the config names, and whether each file is there. */
  images: Record<string, boolean>
  signing: {
    /** Which of `SIGNING_PROPERTIES` have a value. */
    set: string[]
    storeFileExists: boolean
    /** In a generated `android/`; null when it has not been generated. */
    releaseUsesDebugKey: boolean | null
  }
}

export interface ExpoConfig {
  name?: string
  scheme?: string | string[]
  icon?: string
  android?: { package?: string; icon?: string; adaptiveIcon?: { foregroundImage?: string } }
  extra?: { origin?: unknown }
}

export interface Problem {
  wrong: string
  fix: string
}
export interface Check {
  id: string
  title: string
  /** A `warning` has problems that do not stop the build that was asked about. */
  status: 'ok' | 'warning' | 'failed'
  problems: Problem[]
}

const INSTALL = 'pnpm install'
/** Where the app's own ids and origin are written; `app.config.ts` passes them on. */
const SETTINGS = `${APP}/mobile.config.ts`
/** The scheme, which the server reads too. */
const IDENTITY = `${APP}/identity.ts`

const FOR_A_RELEASE = new Set(['signing', 'verified-link'])

/** `release`: a build for a store, which has to be signed. A debug build signs itself. */
export function runChecks(facts: Facts, { release = false } = {}): Check[] {
  const checks = [
    { id: 'kit', title: 'Kit version', problems: kitVersion(facts) },
    { id: 'native-versions', title: 'Native library versions', problems: nativeVersions(facts) },
    { id: 'react', title: 'One React', problems: oneReact(facts) },
    { id: 'node', title: 'Node', problems: nodeVersion(facts) },
    { id: 'jdk', title: 'JDK 17', problems: jdk(facts) },
    { id: 'android-sdk', title: 'Android SDK', problems: androidSdk(facts) },
    { id: 'identity', title: 'App id, scheme and origin', problems: identity(facts) },
    { id: 'sign-in', title: 'Sign-in return link', problems: signInLink(facts) },
    { id: 'verified-link', title: 'Verified return link', problems: verifiedLink(facts) },
    { id: 'icons', title: 'Icons', problems: icons(facts) },
    { id: 'signing', title: 'Release signing', problems: signing(facts) },
  ]
  return checks.map(({ id, title, problems }) => {
    const bad = FOR_A_RELEASE.has(id) && !release ? 'warning' : 'failed'
    return { id, title, status: problems.length === 0 ? 'ok' : bad, problems }
  })
}

function kitVersion({ kit: { version, wants } }: Facts): Problem[] {
  if (!version || !wants) {
    const file = version ? 'packages/plugin-mobile/plugin.json' : '.rocketflare.json'
    return [{ wrong: `${file} does not say which kit version.`, fix: `Restore ${file} from git` }]
  }
  if (semver.satisfies(version, wants)) return []
  return [
    {
      wrong: `This app is on kit ${version}; the mobile plugin needs ${wants}. An older kit cannot sign anyone in to a phone app.`,
      fix: 'pnpm kit:upgrade',
    },
  ]
}

/** What stops the version checks from saying anything at all. */
function notReadable({ manifest, lockfile, expoList }: Facts): Problem | null {
  if (!manifest) {
    return { wrong: `There is no ${APP}/package.json.`, fix: 'pnpm plugin add mobile --apply' }
  }
  if (!lockfile?.importers?.[APP]) {
    return { wrong: `pnpm-lock.yaml does not list ${APP}.`, fix: INSTALL }
  }
  if (!expoList) return { wrong: `Expo is not installed in ${APP}.`, fix: INSTALL }
  return null
}

const REACT = new Set(['react', 'react-dom'])

function nativeVersions(facts: Facts): Problem[] {
  const unreadable = notReadable(facts)
  if (unreadable) return [unreadable]
  const { manifest, lockfile, installed } = facts
  const list = facts.expoList as Record<string, string>
  const declared = { ...manifest?.devDependencies, ...manifest?.dependencies }
  // Expo's list leaves out React Native's own packages, which move with it.
  const wants = (name: string) =>
    list[name] ?? (name === '@react-native/metro-config' ? list['react-native'] : undefined)
  const problems: Problem[] = []
  const pin = (name: string) =>
    `Set "${name}": "${wants(name)}" in ${APP}/package.json, then ${INSTALL}`

  const misdeclared = new Set<string>()
  for (const [name, range] of Object.entries(declared)) {
    const wanted = wants(name)
    if (!wanted || REACT.has(name) || declaredFits(range, wanted)) continue
    misdeclared.add(name)
    problems.push({
      wrong: `${name} is declared as ${range}; this Expo SDK is built for ${wanted}.`,
      fix: pin(name),
    })
  }

  const found = new Map<string, Found[]>()
  for (const entry of reachable(lockfile as Lockfile, APP)) {
    if (!wants(entry.name) || REACT.has(entry.name)) continue
    found.set(entry.name, [...(found.get(entry.name) ?? []), entry])
  }
  for (const [name, entries] of found) {
    const wanted = wants(name) as string
    const wrong = entries.filter(e => !semver.satisfies(e.version, wanted))
    for (const entry of wrong) {
      const by = entry.via.length > 0 ? `, brought in by ${entry.via.join(' > ')}` : ''
      problems.push({
        wrong: `${name} resolves to ${entry.version}${by}; this Expo SDK is built for ${wanted}.`,
        // Declared right and resolved wrong: the pin is there, and something else asks for more.
        fix:
          name in declared && !misdeclared.has(name)
            ? `Add "${name}": "${wanted}" to "overrides" in pnpm-workspace.yaml, then ${INSTALL}`
            : pin(name),
      })
    }
    if (wrong.length === 0 && entries.length > 1) {
      problems.push({
        wrong: `${name} is installed twice: ${entries.map(e => e.version).join(' and ')}.`,
        fix: 'pnpm dedupe',
      })
    }
  }

  if (installed && importerState(installed, APP) !== importerState(lockfile, APP)) {
    problems.push({ wrong: 'node_modules is not what pnpm-lock.yaml says.', fix: INSTALL })
  }
  return problems
}

/** A range that cannot resolve to anything outside Expo's. */
function declaredFits(range: string, wanted: string): boolean {
  // `catalog:`, `workspace:` and tags say nothing here; what they resolve to is checked anyway.
  if (!semver.validRange(range)) return true
  return semver.subset(range, wanted)
}

function oneReact(facts: Facts): Problem[] {
  // Already said once, by the first check.
  if (notReadable(facts)) return []
  const list = facts.expoList as Record<string, string>
  const declared = { ...facts.manifest?.devDependencies, ...facts.manifest?.dependencies }
  const inApp = reachable(facts.lockfile as Lockfile, APP).filter(e => !e.linked)
  const problems: Problem[] = []
  for (const name of REACT) {
    const wanted = list[name]
    if (!wanted) continue
    const fix = `Set "${name}": "${wanted}" in ${APP}/package.json, then ${INSTALL}`
    if (!(name in declared)) {
      problems.push({ wrong: `${name} is not declared, so pnpm picks a newer one.`, fix })
    }
    // Linked packages keep the web app's React: Expo's bundler gives them this app's.
    const others = inApp.filter(e => e.name === name && !semver.satisfies(e.version, wanted))
    for (const { version, via } of others) {
      const by = via.length > 0 ? ` through ${via.join(' > ')}` : ''
      problems.push({ wrong: `${name} ${version} is installed${by}; Expo needs ${wanted}.`, fix })
    }
  }
  return problems
}

function nodeVersion({ node }: Facts): Problem[] {
  return node.wants
    .filter(({ range }) => !semver.satisfies(node.version, range))
    .map(({ by, range }) => ({
      wrong: `Node is ${node.version}; ${by} needs ${range}.`,
      fix: 'nvm install && nvm use (the version is in .nvmrc)',
    }))
}

function jdk({ java }: Facts): Problem[] {
  const fix = 'Install JDK 17 (macOS: brew install openjdk@17) and set JAVA_HOME to it'
  if (!java.version) {
    const where =
      java.from === 'JAVA_HOME' ? 'JAVA_HOME has no working java.' : 'No java was found.'
    return [{ wrong: where, fix }]
  }
  if (java.version.split('.')[0] === '17') return []
  return [{ wrong: `The JDK (from ${java.from}) is ${java.version}; the build needs 17.`, fix }]
}

function androidSdk({ android }: Facts): Problem[] {
  if (android.home === 'unset') {
    const fix = 'Install the Android command-line tools and set ANDROID_HOME to the SDK folder'
    return [{ wrong: 'ANDROID_HOME is not set.', fix }]
  }
  if (android.home === 'missing') {
    return [
      {
        wrong: 'ANDROID_HOME names a folder that does not exist.',
        fix: 'Set it to the SDK folder',
      },
    ]
  }
  if (!android.wants) {
    return [{ wrong: `React Native is not installed in ${APP}.`, fix: INSTALL }]
  }
  const { compileSdk, buildTools } = android.wants
  const problems: Problem[] = []
  // From 37 the SDK names a platform with its minor version, `android-37.0`.
  const names = [`android-${compileSdk}`, `android-${compileSdk}.0`]
  if (!names.some(name => android.platforms.includes(name))) {
    problems.push({
      wrong: `Android platform ${compileSdk} is not installed.`,
      fix: `sdkmanager "platforms;${Number(compileSdk) >= 37 ? names[1] : names[0]}"`,
    })
  }
  if (!android.buildTools.includes(buildTools)) {
    problems.push({
      wrong: `Android build-tools ${buildTools} are not installed.`,
      fix: `sdkmanager "build-tools;${buildTools}"`,
    })
  }
  return problems
}

const PLACEHOLDER =
  /(^|[^a-z])(example|placeholder|change-?me|todo|your-?(app|company|domain|org))/i
const ANDROID_ID = /^[a-z]\w*(\.[a-z]\w*)+$/i
const SCHEME = /^[a-z][a-z0-9+.-]*$/
const LOCAL = /^(localhost|127\.0\.0\.1|10\.0\.2\.2)$/

function identity({ config }: Facts): Problem[] {
  if ('error' in config) {
    return [
      {
        wrong: `Expo cannot read the app's config: ${config.error}`,
        fix: `Fix ${APP}/app.config.ts`,
      },
    ]
  }
  const { android, scheme, extra } = config.value
  const problems: Problem[] = []
  const field = (what: string, value: unknown, valid: (v: string) => boolean, fix: string) => {
    if (typeof value !== 'string' || value === '')
      problems.push({ wrong: `${what} is not set.`, fix })
    else if (PLACEHOLDER.test(value)) {
      problems.push({ wrong: `${what} is still the placeholder ${value}.`, fix })
    } else if (!valid(value)) problems.push({ wrong: `${what} ${value} is not valid.`, fix })
  }
  field(
    'The Android app id (android.package)',
    android?.package,
    v => ANDROID_ID.test(v),
    `In ${SETTINGS}, set it to your own, such as com.acme.crm. It can never change once the app is in a store`
  )
  field(
    'The scheme',
    Array.isArray(scheme) ? scheme[0] : scheme,
    v => SCHEME.test(v),
    `In ${IDENTITY}, set it to a word of your app's own, lower-case, such as acmecrm`
  )
  field(
    'The origin (extra.origin)',
    extra?.origin,
    validOrigin,
    `In ${SETTINGS}, set it to where the app is deployed, https and no path, such as https://app.acme.com`
  )
  return problems
}

/** Written once, in `identity.ts`. Written again anywhere else, it can differ, and nobody signs in. */
function signInLink({ config, schemes }: Facts): Problem[] {
  if ('error' in schemes) {
    return [
      {
        wrong: `The scheme cannot be read: ${schemes.error}`,
        fix: `Fix ${IDENTITY} and ${SETTINGS}`,
      },
    ]
  }
  const { server, app } = schemes
  // An unreadable config is already said once, by the identity check.
  const built = 'error' in config ? [app] : [config.value.scheme ?? []].flat()
  const wrong = [...new Set([app, ...built])].filter(scheme => scheme !== server)
  return wrong.map(scheme => ({
    wrong: `The app uses ${scheme}://auth, and the server signs people in to ${server}://auth only.`,
    fix: `Write the scheme in ${IDENTITY} only: ${SETTINGS} takes it from there, and app.config.ts from ${SETTINGS}`,
  }))
}

/** Without it, another app on the phone can claim the scheme and be handed the sign-in. */
function verifiedLink({ links }: Facts): Problem[] {
  // Already said once, by the sign-in check.
  if (!links) return []
  const { verifiedOrigins, origin, ids, stale } = links
  if (verifiedOrigins.length === 0) {
    return [
      {
        wrong: 'Sign-in returns by the scheme, which another app on the phone can claim.',
        fix: `Fill in "ids" in ${SETTINGS}, run "mobile links", deploy, and set verifiedOrigins in ${IDENTITY}`,
      },
    ]
  }
  const problems: Problem[] = verifiedOrigins
    .filter(o => !o.startsWith('https://') || !validOrigin(o))
    .map(o => ({
      wrong: `verifiedOrigins has ${o}.`,
      fix: `In ${IDENTITY}, write https and no path`,
    }))
  if (!verifiedOrigins.includes(origin)) {
    problems.push({
      wrong: `This build is for ${origin}, which is not in verifiedOrigins, and its server takes no other link.`,
      fix: `Add it in ${IDENTITY}`,
    })
  }
  const wrongIds = idProblems(ids)
  for (const wrong of wrongIds) problems.push({ wrong, fix: `Set it under "ids" in ${SETTINGS}` })
  if (wrongIds.length === 0) {
    for (const file of stale)
      problems.push({
        wrong: `${file} does not match the ids.`,
        fix: 'Run "mobile links" and deploy',
      })
  }
  return problems
}

function validOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false
  const url = new URL(value)
  // Android refuses plain http in a release, and a development build talks to this machine.
  const secure = url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL.test(url.hostname))
  return secure && url.origin === value
}

function icons({ config, images }: Facts): Problem[] {
  // Already said once, by the identity check.
  if ('error' in config) return []
  const { icon, android } = config.value
  const problems: Problem[] = []
  if (!icon && !android?.icon) {
    problems.push({
      wrong: 'The app has no icon.',
      fix: `Add a 1024 x 1024 PNG under ${APP}/ and name it in "icon"`,
    })
  }
  if (!android?.adaptiveIcon?.foregroundImage) {
    problems.push({
      wrong: 'The app has no Android adaptive icon.',
      fix: `Add a 1024 x 1024 PNG with a clear margin and name it in "android.adaptiveIcon.foregroundImage"`,
    })
  }
  for (const [file, exists] of Object.entries(images)) {
    if (!exists) {
      problems.push({ wrong: `The icon ${file} does not exist.`, fix: `Add it under ${APP}/` })
    }
  }
  return problems
}

function signing({ signing: { set, storeFileExists, releaseUsesDebugKey } }: Facts): Problem[] {
  const problems: Problem[] = []
  const missing = SIGNING_PROPERTIES.filter(name => !set.includes(name))
  if (missing.length > 0) {
    problems.push({
      wrong: `Not set: ${missing.join(', ')}.`,
      fix: 'Make a key with keytool and set these in ~/.gradle/gradle.properties, never in the repository',
    })
  }
  // The value itself is never shown.
  if (set.includes('MOBILE_UPLOAD_STORE_FILE') && !storeFileExists) {
    problems.push({
      wrong: 'MOBILE_UPLOAD_STORE_FILE names a file that does not exist.',
      fix: 'Set it to the full path of the keystore',
    })
  }
  if (releaseUsesDebugKey) {
    problems.push({
      wrong: 'The generated android/ signs a release with the debug key.',
      fix: `Generate it again once the key is set: cd ${APP} && npx expo prebuild --clean -p android`,
    })
  }
  return problems
}
