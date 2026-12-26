/**
 * `<cli> mobile preview`: asks this project's own dev server for a pairing code, and shows it as a
 * QR code. The request goes to this machine only, never to the tunnel's address.
 */
import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { parseEnv, styleText } from 'node:util'
import { CliError, type CommandContext } from '@rocketflare/kit-cli/plugins/api'
import { renderUnicodeCompact } from 'uqr'
import type { z } from 'zod'
import {
  type PreviewProject,
  pairingLink,
  previewProjectSchema,
  showCode,
  startPreviewRoute,
} from '../contracts/preview'
import { type Env, findRoot } from '../doctor/facts'
import { signPreview } from '../preview-proof'

type Started = z.infer<typeof startPreviewRoute.response>

const TUNNEL_WARNING =
  'while the tunnel runs, anyone who has this address can sign in as anyone, with no password. ' +
  'The code does not protect it. Use made-up data, and stop the tunnel afterwards.'

const isLocal = (address: string) => address.startsWith('http:')

export async function runMobilePreview(
  ctx: CommandContext,
  { cwd, env }: { cwd: string; env: Env }
): Promise<void> {
  const root = findRoot(cwd)
  if (!root)
    throw new CliError('Run this inside the app: no pnpm-lock.yaml was found here or above')
  const { key, ports } = readServer(root, env)
  const project = await readProject(root)
  const started = await start(ctx.fetch, ports, await signPreview(key, project))
  ctx.out.data(started, () => previewText(project.name, started))
  if (!isLocal(started.address)) ctx.log.warn(TUNNEL_WARNING)
}

/** The dev server's key and where it listens. The tunnel always serves 3000. */
export function readServer(root: string, env: Env): { key: string; ports: string[] } {
  const web = path.join(root, 'apps/web')
  const file = path.join(web, '.dev.vars')
  const vars = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {}
  const key = vars.OAUTH_ENCRYPTION_KEY
  if (!key)
    throw new CliError('apps/web/.dev.vars has no OAUTH_ENCRYPTION_KEY: set the app up first')
  const port = env.DEV_PORT || vars.DEV_PORT || '3000'
  const tunnel = existsSync(path.join(web, '.dev.vars.tunnel'))
  return { key, ports: [...new Set(tunnel ? ['3000', port] : [port])] }
}

/**
 * `mobile.config.ts` as Node runs it, in a process of its own. It is read here and signed, so the
 * Worker never loads the phone app's code and nobody writes the values twice.
 */
export async function readProject(root: string): Promise<PreviewProject> {
  const app = path.join(root, 'apps/mobile')
  const script = `import('./mobile.config.ts').then(m => console.log('\\n' + JSON.stringify(m.mobile)))`
  const said = await new Promise<string>((resolve, reject) => {
    execFile(process.execPath, ['-e', script], { cwd: app }, (error, stdout, stderr) =>
      error
        ? reject(new CliError(`apps/mobile/mobile.config.ts did not load.\n${stderr.trim()}`))
        : resolve(stdout.trim().split('\n').at(-1) ?? '')
    )
  })
  const { pages = [], ...mobile } = JSON.parse(said)
  const checked = previewProjectSchema.safeParse({ ...mobile, pages })
  if (checked.success) return checked.data
  const wrong = checked.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`).join('\n')
  throw new CliError(`Preview cannot use apps/mobile/mobile.config.ts:\n${wrong}`)
}

async function start(
  fetch: CommandContext['fetch'],
  ports: readonly string[],
  signed: string
): Promise<Started> {
  let problem = ''
  for (const port of ports) {
    const res = await fetch(`http://localhost:${port}${startPreviewRoute.path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signed }),
    }).catch(() => null)
    if (res?.ok) return startPreviewRoute.response.parse(await res.json())
    problem = !res
      ? `Nothing answers on port ${port}. Start the app first: pnpm dev, or pnpm dev:tunnel.`
      : res.status === 404
        ? `The app on port ${port} is not a development server with the mobile plugin. Preview opens no other.`
        : res.status === 403
          ? `The app on port ${port} is another project, or started before .dev.vars last changed. Restart it.`
          : `The app on port ${port} answered ${res.status}. Its own log says why.`
  }
  throw new CliError(problem)
}

export function previewText(name: string, { code, address, seconds }: Started): string {
  const { port } = new URL(address)
  const lines = [
    // Black on white whatever the terminal's colours: a scanner does not read the opposite.
    ...renderUnicodeCompact(pairingLink(address, code), { border: 2 })
      .split('\n')
      .map(line => styleText(['whiteBright', 'bgBlack'], line)),
    '',
    `Scan this with the Preview app within ${seconds} seconds to open ${name}.`,
    '',
    `  Address  ${address}`,
    `  Code     ${showCode(code)}`,
    '',
    ...(isLocal(address)
      ? [
          'This address works over USB only. Connect the phone, and run this once:',
          `  adb reverse tcp:${port} tcp:${port}`,
          'For a phone that is not connected, run pnpm dev:tunnel instead of pnpm dev.',
        ]
      : []),
  ]
  return lines.join('\n')
}
