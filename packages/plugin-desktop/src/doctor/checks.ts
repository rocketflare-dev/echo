/** What has to be right before a build is started. Pure: `./facts.ts` reads the machine. */
import semver from 'semver'
import { configProblems, type DesktopConfig } from '../build/config'

export const APP = 'apps/desktop'
const SETTINGS = `${APP}/desktop.config.ts`
/** The oldest Rust that Tauri's plugins build with: `rust-version` in `engine/Cargo.toml`. */
export const RUST = '1.94.0'

/** Of `assets/icon.png` as the plugin brings it. */
export const DEFAULT_ICON = 'd9f6f2454acf588d1c269333bb4a73c0a7f4646b35b8a5ab9621e0283f6ce714'

export interface Facts {
  platform: NodeJS.Platform
  /** The kit this app is on, and the range the plugin's `plugin.json` asks for. */
  kit: { version: string | null; wants: string | null }
  rust: string | null
  /** The system's own build tools: null when they are there, or what is missing. */
  systemTools: string | null
  config: { value: DesktopConfig } | { error: string }
  /** The name and scheme in `identity.ts`, which the server reads. */
  identity: { name: string; scheme: string } | null
  /** Hash of `assets/icon.png`; null when it is not there. */
  icon: string | null
  signing: {
    /** `bundle.macOS.signingIdentity`, or what the environment says instead. */
    macIdentity: string | null
    /** The certificates this Mac can sign with; null when the build brings its own (`APPLE_CERTIFICATE`). */
    macCertificates: readonly string[] | null
    /** The environment holds what Apple's notary asks for. */
    canNotarise: boolean
    hasUpdateKey: boolean
    /** `bundle.windows` names a certificate or a command that signs. */
    signsWindows: boolean
  }
}

export interface Problem {
  wrong: string
  fix: string
}
export interface Check {
  id: string
  title: string
  /** A `warning` has problems that stop a release and not a build for this machine. */
  status: 'ok' | 'warning' | 'failed'
  problems: Problem[]
}

const FOR_A_RELEASE = new Set(['own', 'signing', 'updates'])

export function runChecks(facts: Facts, { release = false } = {}): Check[] {
  const checks = [
    { id: 'kit', title: 'Kit version', problems: kit(facts) },
    { id: 'rust', title: 'Rust', problems: rust(facts) },
    { id: 'system', title: 'Build tools of the system', problems: system(facts) },
    { id: 'config', title: 'Settings', problems: config(facts) },
    { id: 'own', title: 'Your own id, origin and icon', problems: own(facts) },
    { id: 'signing', title: 'Release signing', problems: signing(facts) },
    { id: 'updates', title: 'Automatic updates', problems: updates(facts) },
  ]
  return checks.map(({ id, title, problems }) => {
    const bad = FOR_A_RELEASE.has(id) && !release ? 'warning' : 'failed'
    return { id, title, status: problems.length === 0 ? 'ok' : bad, problems }
  })
}

function kit({ kit: { version, wants } }: Facts): Problem[] {
  if (!version || !wants) {
    const file = version ? 'packages/plugin-desktop/plugin.json' : '.rocketflare.json'
    return [{ wrong: `${file} does not say which kit version.`, fix: `Restore ${file} from git` }]
  }
  if (semver.satisfies(version, wants)) return []
  const wrong = `This app is on kit ${version}; the desktop plugin needs ${wants}.`
  return [{ wrong, fix: 'pnpm kit:upgrade' }]
}

function rust({ rust: version }: Facts): Problem[] {
  if (!version)
    return [{ wrong: 'Rust is not installed.', fix: 'Install it from https://rustup.rs' }]
  if (semver.gte(version, RUST)) return []
  return [
    { wrong: `Rust ${version} is too old: ${RUST} or later is needed.`, fix: 'rustup update' },
  ]
}

const TOOLS: Partial<Record<NodeJS.Platform, string>> = {
  darwin: 'xcode-select --install',
  linux: 'Install what https://v2.tauri.app/start/prerequisites/#linux lists for your system',
}

function system({ systemTools, platform }: Facts): Problem[] {
  if (!systemTools) return []
  const fix = TOOLS[platform] ?? 'See https://v2.tauri.app/start/prerequisites/'
  return [{ wrong: systemTools, fix }]
}

function config({ config, identity }: Facts): Problem[] {
  if ('error' in config) {
    return [{ wrong: `${SETTINGS} does not load: ${config.error}`, fix: `Correct ${SETTINGS}` }]
  }
  const { value } = config
  const problems = configProblems(value).map(wrong => ({ wrong, fix: `Correct ${SETTINGS}` }))
  if (identity && (identity.name !== value.name || identity.scheme !== value.scheme)) {
    problems.push({
      wrong: 'The app and the server have different names or schemes.',
      fix: `Take both from identity.ts in ${SETTINGS}`,
    })
  }
  return problems
}

function own({ config, icon }: Facts): Problem[] {
  const problems: Problem[] = []
  if ('value' in config) {
    const { id, origin } = config.value
    if (id.startsWith('com.example.'))
      problems.push({ wrong: `The id is still ${id}.`, fix: `Set \`id\` in ${SETTINGS}` })
    if (!origin.startsWith('https:') || new URL(origin).hostname.endsWith('.example.com'))
      problems.push({ wrong: `The origin is ${origin}.`, fix: `Set \`origin\` in ${SETTINGS}` })
  }
  if (icon === null || icon === DEFAULT_ICON) {
    problems.push({
      wrong: 'The icon is the one the plugin came with.',
      fix: `Replace ${APP}/assets/icon.png and run: pnpm --dir ${APP} icon`,
    })
  }
  return problems
}

const GUIDE = '.claude/skills/desktop-release'

function signing({ platform, signing }: Facts): Problem[] {
  const { macIdentity, macCertificates, canNotarise, signsWindows } = signing
  if (platform === 'win32' && !signsWindows) {
    const wrong = 'Nothing signs the installer: Windows warns whoever opens it.'
    return [{ wrong, fix: `Follow ${GUIDE}/windows.md` }]
  }
  if (platform !== 'darwin') return []
  const problems: Problem[] = []
  if (!macIdentity || macIdentity === '-') {
    problems.push({
      wrong: 'No Developer ID: people have to allow the app in Privacy & Security before it opens.',
      fix: `Set APPLE_SIGNING_IDENTITY to your "Developer ID Application" certificate: ${GUIDE}/macos.md`,
    })
  } else if (!macIdentity.startsWith('Developer ID Application')) {
    problems.push({
      wrong: `Apple's notary does not take what "${macIdentity}" signs.`,
      fix: 'Name a "Developer ID Application" certificate in APPLE_SIGNING_IDENTITY',
    })
  } else if (macCertificates && !macCertificates.some(name => name.includes(macIdentity))) {
    problems.push({
      wrong: `This Mac cannot sign as "${macIdentity}".`,
      fix: `Install the certificate with its private key: ${GUIDE}/macos.md, step 2`,
    })
  }
  if (!canNotarise) {
    problems.push({
      wrong: 'Apple cannot be asked to check the app.',
      fix: 'Set APPLE_ID, APPLE_PASSWORD and APPLE_TEAM_ID, or APPLE_API_ISSUER, APPLE_API_KEY and APPLE_API_KEY_PATH',
    })
  }
  return problems
}

function updates({ config, signing: { hasUpdateKey } }: Facts): Problem[] {
  if (!('value' in config)) return []
  if (!config.value.updates) {
    const wrong = 'The app will not update itself: people have to install each version by hand.'
    return [{ wrong, fix: `Set \`updates\` in ${SETTINGS}` }]
  }
  if (hasUpdateKey) return []
  const fix = `Set TAURI_SIGNING_PRIVATE_KEY: ${GUIDE}/SKILL.md`
  return [{ wrong: 'An update could not be signed.', fix }]
}
