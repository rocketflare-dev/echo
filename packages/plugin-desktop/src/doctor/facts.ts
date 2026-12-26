/** Reads the checkout and the machine for `./checks.ts`. Changes nothing. */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DesktopConfig } from '../build/config'
import { notaryLogin } from '../build/notarize'
import { APP, type Facts } from './checks'

export type Env = Record<string, string | undefined>

/** The app's root, from anywhere in it. */
export function findRoot(from: string): string | null {
  for (let dir = path.resolve(from); ; dir = path.dirname(dir)) {
    if (existsSync(path.join(dir, 'pnpm-lock.yaml'))) return dir
    if (dir === path.dirname(dir)) return null
  }
}

function json(file: string) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

const said = (command: string, args: string[], env: Env): string | null => {
  const { status, stdout } = spawnSync(command, args, {
    encoding: 'utf8',
    env: env as NodeJS.ProcessEnv,
  })
  return status === 0 ? stdout.trim() : null
}

function missingTools(platform: NodeJS.Platform, env: Env): string | null {
  if (platform === 'darwin')
    return said('xcode-select', ['-p'], env) ? null : "Apple's command line tools are missing."
  if (platform === 'linux')
    return said('pkg-config', ['--exists', 'webkit2gtk-4.1'], env) === null
      ? 'WebKitGTK 4.1 and its headers are missing.'
      : null
  return null
}

const load = (root: string, file: string) =>
  import(/* @vite-ignore */ pathToFileURL(path.join(root, APP, file)).href)

export async function readFacts(root: string, env: Env): Promise<Facts> {
  const icon = path.join(root, APP, 'assets/icon.png')
  const tauri = json(path.join(root, APP, 'src-tauri/tauri.conf.json'))
  const { platform } = process
  return {
    platform,
    kit: {
      version: json(path.join(root, '.rocketflare.json'))?.kit?.version ?? null,
      wants: json(path.join(root, 'packages/plugin-desktop/plugin.json'))?.kit ?? null,
    },
    rust: /^rustc (\d+\.\d+\.\d+)/.exec(said('rustc', ['--version'], env) ?? '')?.[1] ?? null,
    systemTools: missingTools(platform, env),
    config: await load(root, 'desktop.config.ts').then(
      module => ({ value: module.desktop as DesktopConfig }),
      error => ({ error: String((error as Error)?.message ?? error) })
    ),
    identity: await load(root, 'identity.ts').then(
      module => module.identity,
      () => null
    ),
    icon: existsSync(icon) ? createHash('sha256').update(readFileSync(icon)).digest('hex') : null,
    signing: {
      macIdentity: env.APPLE_SIGNING_IDENTITY ?? tauri?.bundle?.macOS?.signingIdentity ?? null,
      macCertificates:
        platform !== 'darwin' || env.APPLE_CERTIFICATE
          ? null
          : (said('security', ['find-identity', '-v', '-p', 'codesigning'], env) ?? '').split('\n'),
      canNotarise: notaryLogin(env) !== null,
      hasUpdateKey: Boolean(env.TAURI_SIGNING_PRIVATE_KEY),
      signsWindows: Boolean(
        tauri?.bundle?.windows?.signCommand || tauri?.bundle?.windows?.certificateThumbprint
      ),
    },
  }
}
