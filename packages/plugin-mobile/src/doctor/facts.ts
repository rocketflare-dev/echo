/** Reads this checkout and this machine for `./checks.ts`. No network, and nothing is written. */
import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
// js-yaml, not yaml: yaml's CommonJS build stops the app's bundled CLI from starting.
import { load as parseYaml } from 'js-yaml'
import { APP, type ExpoConfig, type Facts, SIGNING_PROPERTIES } from './checks'
import { type LinkIds, linkFiles, PUBLIC } from './links'
import type { Lockfile } from './lockfile'

export type Env = Readonly<Record<string, string | undefined>>

/** The checkout `from` is in: the nearest folder up with a pnpm lockfile. */
export function findRoot(from: string): string | null {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, 'pnpm-lock.yaml'))) return dir
    if (dir === path.dirname(dir)) return null
  }
}

function read<T>(file: string, as: (text: string) => T): T | null {
  try {
    return as(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}
const parseLockfile = (text: string) => parseYaml(text) as Lockfile
const list = (dir: string) => (existsSync(dir) ? readdirSync(dir) : [])

interface Output {
  ok: boolean
  stdout: string
  stderr: string
}
function run(command: string, args: string[], cwd: string, env: Env): Promise<Output> {
  return new Promise(resolve => {
    const options = { cwd, env: env as NodeJS.ProcessEnv, timeout: 60_000, maxBuffer: 2 ** 24 }
    execFile(command, args, options, (error, stdout, stderr) =>
      resolve({ ok: !error, stdout, stderr })
    )
  })
}

export async function readFacts(root: string, env: Env): Promise<Facts> {
  const app = path.join(root, APP)
  const inApp = (...parts: string[]) => path.join(app, 'node_modules', ...parts)
  const [java, config, own] = await Promise.all([
    readJava(root, env),
    readConfig(app, env),
    readApp(app, env),
  ])
  const named = 'value' in config ? iconsOf(config.value) : []
  return {
    manifest: read(path.join(app, 'package.json'), JSON.parse),
    kit: {
      version: read(path.join(root, '.rocketflare.json'), JSON.parse)?.kit?.version ?? null,
      wants: read(path.join(root, 'packages/plugin-mobile/plugin.json'), JSON.parse)?.kit ?? null,
    },
    lockfile: read(path.join(root, 'pnpm-lock.yaml'), parseLockfile),
    installed: read(path.join(root, 'node_modules/.pnpm/lock.yaml'), parseLockfile),
    expoList: read(inApp('expo/bundledNativeModules.json'), JSON.parse),
    node: { version: process.versions.node, wants: nodeRanges(root, inApp) },
    java,
    android: readAndroid(env, inApp),
    config,
    schemes: 'error' in own ? own : own.schemes,
    links: 'error' in own ? null : readLinks(root, own),
    images: Object.fromEntries(named.map(file => [file, existsSync(path.resolve(app, file))])),
    signing: readSigning(app, env),
  }
}

function nodeRanges(root: string, inApp: (...parts: string[]) => string) {
  const wants: Facts['node']['wants'] = []
  const sources = [
    ['this app', path.join(root, 'package.json')],
    ['Expo', inApp('expo/package.json')],
    ['React Native', inApp('react-native/package.json')],
  ] as const
  for (const [by, file] of sources) {
    const range = read(file, JSON.parse)?.engines?.node
    if (range) wants.push({ by, range })
  }
  return wants
}

async function readJava(root: string, env: Env): Promise<Facts['java']> {
  const home = env.JAVA_HOME
  const command = home ? path.join(home, 'bin/java') : 'java'
  const { stdout, stderr } = await run(command, ['-version'], root, env)
  const version = /version "([^"]+)"/.exec(stderr + stdout)?.[1] ?? null
  return { version, from: home ? 'JAVA_HOME' : 'PATH' }
}

function readAndroid(env: Env, inApp: (...parts: string[]) => string): Facts['android'] {
  const home = env.ANDROID_HOME || env.ANDROID_SDK_ROOT
  const wants = read(inApp('react-native/gradle/libs.versions.toml'), text => {
    const value = (key: string) => new RegExp(`^${key}\\s*=\\s*"([^"]+)"`, 'm').exec(text)?.[1]
    const [compileSdk, buildTools] = [value('compileSdk'), value('buildTools')]
    return compileSdk && buildTools ? { compileSdk, buildTools } : null
  })
  return {
    home: !home ? 'unset' : existsSync(home) ? 'ok' : 'missing',
    platforms: home ? list(path.join(home, 'platforms')) : [],
    buildTools: home ? list(path.join(home, 'build-tools')) : [],
    wants,
  }
}

/** Expo's own resolution, so an `app.config.ts` counts as well as an `app.json`. */
async function readConfig(app: string, env: Env): Promise<Facts['config']> {
  const expo = path.join(app, 'node_modules/.bin/expo')
  if (!existsSync(expo)) return { error: 'Expo is not installed (pnpm install).' }
  const quiet = { ...env, EXPO_OFFLINE: '1', EXPO_NO_TELEMETRY: '1' }
  const { stdout, stderr, ok } = await run(expo, ['config', '--json'], app, quiet)
  const value = ok ? parseConfig(stdout) : null
  if (value) return { value }
  return { error: stderr.trim().split('\n')[0] || 'expo config printed no JSON.' }
}

const OWN = `Promise.all([import('./identity.ts'), import('./mobile.config.ts')]).then(
  ([{ identity }, { mobile, ids }]) =>
    console.log('\\n' + JSON.stringify({
      schemes: { server: identity.scheme, app: mobile.scheme },
      verifiedOrigins: identity.verifiedOrigins ?? [],
      origin: mobile.origin,
      ids: ids ?? {},
    })))`

export interface OwnSettings {
  schemes: { server: string; app: string }
  verifiedOrigins: string[]
  origin: string
  ids: LinkIds
}

/** `identity.ts` and `mobile.config.ts` as Node runs them. */
export async function readApp(app: string, env: Env): Promise<OwnSettings | { error: string }> {
  const { ok, stdout, stderr } = await run(process.execPath, ['-e', OWN], app, env)
  if (ok) return JSON.parse(stdout.trim().split('\n').at(-1) ?? '')
  return { error: /^\w*Error.*$/m.exec(stderr)?.[0] ?? 'the files did not load.' }
}

function readLinks(root: string, { verifiedOrigins, origin, ids }: OwnSettings): Facts['links'] {
  const stale = Object.entries(linkFiles(ids))
    .filter(([file, text]) => read(path.join(root, PUBLIC, file), found => found) !== text)
    .map(([file]) => `${PUBLIC}/${file}`)
  return { verifiedOrigins, origin, ids, stale }
}

function parseConfig(text: string): ExpoConfig | null {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const iconsOf = ({ icon, android }: ExpoConfig): string[] => [
  ...new Set(
    [icon, android?.icon, android?.adaptiveIcon?.foregroundImage].filter(f => f !== undefined)
  ),
]

/** Where Gradle itself looks. Values stay in this function. */
function readSigning(app: string, env: Env): Facts['signing'] {
  const gradleHome = env.GRADLE_USER_HOME || path.join(homedir(), '.gradle')
  const file = read(path.join(gradleHome, 'gradle.properties'), text => text) ?? ''
  const propertyOf = (name: string) =>
    env[`ORG_GRADLE_PROJECT_${name}`] ||
    new RegExp(`^\\s*${name}\\s*[=:]\\s*(.+?)\\s*$`, 'm').exec(file)?.[1]
  const store = propertyOf('MOBILE_UPLOAD_STORE_FILE')
  const build = read(path.join(app, 'android/app/build.gradle'), text => text)
  const release =
    build && /buildTypes\s*\{[\s\S]*?\brelease\s*\{([\s\S]*?)\n {8}\}/.exec(build)?.[1]
  return {
    set: SIGNING_PROPERTIES.filter(name => propertyOf(name)),
    storeFileExists: store !== undefined && existsSync(path.resolve(app, 'android/app', store)),
    releaseUsesDebugKey:
      build === null ? null : /signingConfig\s+signingConfigs\.debug/.test(release ?? ''),
  }
}
