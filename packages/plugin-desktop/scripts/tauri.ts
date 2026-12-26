/**
 * Runs Tauri with `apps/desktop/desktop.config.ts`: `node …/tauri.ts dev|build [more]`, from
 * `apps/desktop/`. The file it writes is made again each time.
 */
import { spawnSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { configProblems, type DesktopConfig, tauriConfig } from '../src/build/config.ts'
import { notarizeImages } from './notarize.ts'

const app = process.cwd()
const [command = 'dev', ...more] = process.argv.slice(2)
const { desktop } = (await import(pathToFileURL(path.join(app, 'desktop.config.ts')).href)) as {
  desktop: DesktopConfig
}

const problems = configProblems(desktop)
if (problems.length > 0) {
  console.error(`apps/desktop/desktop.config.ts:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}

// Read as text: the module needs zod, which plain Node resolves only from an installed package.
const contract = readFileSync(new URL('../src/contracts/client-api.ts', import.meta.url), 'utf8')
const clientApi = /CLIENT_API_VERSION = '([\d.]+)'/.exec(contract)?.[1]
if (!clientApi) throw new Error('No CLIENT_API_VERSION in the desktop plugin')

const file = path.join(app, 'src-tauri', 'generated.conf.json')
const debug = command === 'dev' || more.includes('--debug')
writeFileSync(file, `${JSON.stringify(tauriConfig(desktop, clientApi, { debug }), null, 2)}\n`)

const takesConfig = command === 'dev' || command === 'build' || command === 'bundle'
const args = [
  command,
  ...(takesConfig ? ['--config', file] : []),
  // The bundled screens are read from the disk: there is no development server of their own.
  ...(command === 'dev' ? ['--no-dev-server'] : []),
  ...more,
]
const { status } = spawnSync('pnpm', ['exec', 'tauri', ...args], {
  stdio: 'inherit',
  shell: process.platform === 'win32',
})
if (status !== 0) process.exit(status ?? 1)

const identity = process.env.APPLE_SIGNING_IDENTITY
const forOthers = process.platform === 'darwin' && command === 'build' && !debug
if (forOthers && identity && identity !== '-' && !notarizeImages(app, desktop.version))
  process.exit(1)
