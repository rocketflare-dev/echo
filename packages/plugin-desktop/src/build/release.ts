/** The files an update is published as. No import: `scripts/release.ts` loads this in plain Node. */

/** What the updater reads at `updates.url`. */
export interface Latest {
  version: string
  notes?: string
  pub_date: string
  platforms: Record<string, { url: string; signature: string }>
}

const INSTALLERS: readonly [suffix: string, os: string, installer: string][] = [
  ['.app.tar.gz', 'darwin', 'app'],
  ['.AppImage', 'linux', 'appimage'],
  ['.deb', 'linux', 'deb'],
  ['.rpm', 'linux', 'rpm'],
  ['-setup.exe', 'windows', 'nsis'],
  ['.msi', 'windows', 'msi'],
]

/** What the updater calls the machine that takes `file`, or null for a file that is no update. */
export function platformOf(file: string, arch: string): string | null {
  const found = INSTALLERS.find(([suffix]) => file.endsWith(suffix))
  return found ? `${found[1]}-${arch}-${found[2]}` : null
}

/** `acme-1.2.0-darwin-aarch64.app.tar.gz`: a name of its own for each version and machine. */
export function publishedName(file: string, scheme: string, version: string, arch: string) {
  const found = INSTALLERS.find(([suffix]) => file.endsWith(suffix))
  if (!found) throw new Error(`${file} is not an update`)
  const [suffix, os] = found
  return `${scheme}-${version}-${os}-${arch}${suffix}`
}

/** Adds this machine's files to those another machine made of the same version. */
export function merged(before: Latest | null, now: Latest): Latest {
  if (before?.version !== now.version) return now
  return { ...now, platforms: { ...before.platforms, ...now.platforms } }
}
