/** Which versions `pnpm-lock.yaml` gives one workspace package, auto-installed peers included. */

interface Resolved {
  specifier: string
  version: string
}
type Group = Record<string, Resolved>
interface Importer {
  dependencies?: Group
  devDependencies?: Group
  optionalDependencies?: Group
}
interface Snapshot {
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
}
export interface Lockfile {
  importers?: Record<string, Importer>
  snapshots?: Record<string, Snapshot>
}

export interface Found {
  name: string
  version: string
  /** Who brought it in: the shortest way from the app, without the app itself. */
  via: string[]
  /** Reached through another workspace package (`link:`), not from the app's own tree. */
  linked: boolean
}

const direct = (importer: Importer | undefined): [string, Resolved][] =>
  Object.entries({
    ...importer?.optionalDependencies,
    ...importer?.devDependencies,
    ...importer?.dependencies,
  })

/** `packages/kit-ui` for `link:../../packages/kit-ui` as `apps/mobile` writes it. */
function linkedImporter(from: string, link: string): string {
  const parts = from.split('/')
  for (const step of link.slice('link:'.length).split('/')) {
    if (step === '..') parts.pop()
    else if (step !== '.') parts.push(step)
  }
  return parts.join('/')
}

/**
 * A snapshot key: `name@version(peers)`. An alias (`npm:`) is written as the whole key instead of a
 * version, so it is used as it is.
 */
const keyOf = (name: string, version: string) =>
  /^(@[^/]+\/)?[^@/(]+@/.test(version) ? version : `${name}@${version}`
const nameAndVersion = (key: string) => {
  const bare = key.split('(')[0] as string
  const split = bare.lastIndexOf('@')
  return { name: bare.slice(0, split), version: bare.slice(split + 1) }
}

/** Every package `importer` can reach, each name and version once, the shortest way first. */
export function reachable(lockfile: Lockfile, importer: string): Found[] {
  const found = new Map<string, Found>()
  const visited = new Set<string>()
  const queue: { key: string; via: string[]; linked: boolean }[] = []
  const importers = [{ id: importer, via: [] as string[] }]
  const known = new Set([importer])

  const drain = () => {
    for (let next = queue.shift(); next; next = queue.shift()) {
      if (visited.has(next.key)) continue
      visited.add(next.key)
      const { name, version } = nameAndVersion(next.key)
      const id = `${name}@${version}`
      if (!found.has(id)) found.set(id, { name, version, via: next.via, linked: next.linked })
      const snapshot = lockfile.snapshots?.[next.key]
      const deps = { ...snapshot?.optionalDependencies, ...snapshot?.dependencies }
      for (const [dep, resolved] of Object.entries(deps)) {
        if (resolved.startsWith('link:')) continue
        queue.push({ key: keyOf(dep, resolved), via: [...next.via, name], linked: next.linked })
      }
    }
  }

  // The app's own tree first and whole, so that `linked` means only another package brings it.
  for (const { id, via } of importers) {
    for (const [name, { version }] of direct(lockfile.importers?.[id])) {
      if (version.startsWith('link:')) {
        const target = linkedImporter(id, version)
        if (!known.has(target)) importers.push({ id: target, via: [...via, name] })
        known.add(target)
      } else queue.push({ key: keyOf(name, version), via, linked: id !== importer })
    }
    drain()
  }
  return [...found.values()]
}

/** What the lockfile gives an importer, as one comparable string. */
export const importerState = (lockfile: Lockfile | null, importer: string): string | null => {
  const entry = lockfile?.importers?.[importer]
  return entry ? JSON.stringify(direct(entry).sort(([a], [b]) => (a < b ? -1 : 1))) : null
}
