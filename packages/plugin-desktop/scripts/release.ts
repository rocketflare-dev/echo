/**
 * Gathers what the last `pnpm --dir apps/desktop app` built for the updater into one folder with its
 * `latest.json`: `node …/release.ts <folder> [--notes <text>]`, from `apps/desktop/`. Run it on each
 * machine you build on, over the same folder; or bring the folders of all together with
 * `<folder> --from <other>…`. Then upload the folder to where `updates.url` points.
 */
import { copyFileSync, existsSync, globSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import type { DesktopConfig } from '../src/build/config.ts'
import { type Latest, merged, platformOf, publishedName } from '../src/build/release.ts'

const stop = (why: string): never => {
  console.error(why)
  process.exit(1)
}

const app = process.cwd()
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { notes: { type: 'string' }, from: { type: 'boolean' } },
})
const [folder = stop('Name the folder to write to.'), ...others] = positionals
const { notes } = values
mkdirSync(folder, { recursive: true })
if (values.from) {
  bringTogether()
  process.exit()
}
const { desktop } = (await import(pathToFileURL(path.join(app, 'desktop.config.ts')).href)) as {
  desktop: DesktopConfig
}
const { version, scheme, updates = stop('Set `updates` in desktop.config.ts first.') } = desktop

const target = path.join(app, 'src-tauri', 'target')
const HOST = { arm64: 'aarch64', x64: 'x86_64' }[process.arch as string] ?? process.arch
/** `target/<triple>/release/…` when built for another machine. */
const archOf = (file: string) => {
  const [first = ''] = path.relative(target, file).split(path.sep)
  return first === 'release' ? HOST : (first.split('-')[0] ?? HOST)
}

const latest: Latest = {
  version,
  ...(notes && { notes }),
  pub_date: new Date().toISOString(),
  platforms: {},
}
for (const signed of globSync(`${target}/{,*/}release/bundle/*/*.sig`)) {
  const file = signed.slice(0, -'.sig'.length)
  const arch = archOf(file)
  const platform = platformOf(file, arch)
  // A bundle folder keeps what earlier versions left; the Mac's file has no version in its name.
  if (!platform || !existsSync(file)) continue
  if (!platform.startsWith('darwin') && !path.basename(file).includes(version)) continue
  const name = publishedName(file, scheme, version, arch)
  copyFileSync(file, path.join(folder, name))
  const entry = {
    url: new URL(name, updates.url).href,
    signature: readFileSync(signed, 'utf8').trim(),
  }
  // One Mac build may hold both kinds of processor.
  const platforms = arch === 'universal' ? ['darwin-aarch64-app', 'darwin-x86_64-app'] : [platform]
  for (const each of platforms) latest.platforms[each] = entry
  console.log(name)
}
if (Object.keys(latest.platforms).length === 0)
  stop('Nothing signed was built. Set TAURI_SIGNING_PRIVATE_KEY, then: pnpm --dir apps/desktop app')

write(latest)

/** Adds to the folder's `latest.json` what is of the same version. */
function write(now: Latest) {
  const file = path.join(folder, 'latest.json')
  const before = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as Latest) : null
  writeFileSync(file, `${JSON.stringify(merged(before, now), null, 2)}\n`)
  console.log(`latest.json, for ${now.version}`)
}

function bringTogether() {
  const parts = others.map(other => {
    const part = JSON.parse(readFileSync(path.join(other, 'latest.json'), 'utf8')) as Latest
    return { other, part }
  })
  if (new Set(parts.map(({ part }) => part.version)).size !== 1)
    stop(`These are not one version: ${parts.map(p => `${p.other} ${p.part.version}`).join(', ')}`)
  for (const { other, part } of parts) {
    for (const { url } of Object.values(part.platforms)) {
      const name = path.basename(new URL(url).pathname)
      copyFileSync(path.join(other, name), path.join(folder, name))
    }
    write(part)
  }
}
