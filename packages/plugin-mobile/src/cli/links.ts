/**
 * `<cli> mobile links`: writes the files a phone asks the deployed app for before it lets this app, and
 * no other, open the sign-in return link. `--check` asks the deployed app for them, as a phone would.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { CliError, type CommandContext, neutralise } from '@rocketflare/kit-cli/plugins/api'
import { APP } from '../doctor/checks'
import { type Env, findRoot, readApp } from '../doctor/facts'
import { APPLE_FILE, APPLE_HEADERS, idProblems, linkFiles, PUBLIC } from '../doctor/links'

export async function runMobileLinks(
  ctx: CommandContext,
  { cwd, env, check = false }: { cwd: string; env: Env; check?: boolean }
): Promise<boolean> {
  const root = findRoot(cwd)
  if (!root)
    throw new CliError('Run this inside the app: no pnpm-lock.yaml was found here or above')
  const app = await readApp(path.join(root, APP), env)
  if ('error' in app) throw new CliError(`${APP} cannot be read: ${app.error}`)
  const problems = idProblems(app.ids)
  if (problems.length > 0)
    throw new CliError(`Set the ids in ${APP}/mobile.config.ts first.\n${problems.join('\n')}`)
  const files = linkFiles(app.ids)
  if (check) return checkDeployed(ctx, app.verifiedOrigins, files)

  const folder = path.join(root, PUBLIC)
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(folder, file)), { recursive: true })
    writeFileSync(path.join(folder, file), text)
  }
  const headers = path.join(folder, '_headers')
  const current = existsSync(headers) ? readFileSync(headers, 'utf8') : ''
  if (APPLE_FILE in files && !current.includes(APPLE_FILE))
    writeFileSync(headers, `${current.trimEnd()}\n\n${APPLE_HEADERS}`.trimStart())
  const written = Object.keys(files).map(file => `${PUBLIC}/${file}`)
  ctx.out.data({ written }, () => written.map(file => `✔ ${file}`).join('\n'))
  ctx.out.text(
    `\nCommit and deploy them. Then set verifiedOrigins in ${APP}/identity.ts, check with \`mobile links --check\`, deploy again and build the app.`
  )
  return true
}

async function checkDeployed(
  ctx: CommandContext,
  origins: readonly string[],
  files: Record<string, string>
): Promise<boolean> {
  if (origins.length === 0) throw new CliError(`verifiedOrigins is not set in ${APP}/identity.ts`)
  const results = await Promise.all(
    origins.flatMap(origin =>
      Object.entries(files).map(async ([file, wanted]) => ({
        url: `${origin}/${file}`,
        problem: await problemAt(ctx, `${origin}/${file}`, wanted),
      }))
    )
  )
  const ok = results.every(r => !r.problem)
  ctx.out.data({ ok, results }, () =>
    neutralise(
      results
        .map(
          ({ url, problem }) => `${problem ? '✖' : '✔'} ${url}${problem ? `\n    ${problem}` : ''}`
        )
        .join('\n')
    )
  )
  return ok
}

async function problemAt({ fetch }: CommandContext, url: string, wanted: string) {
  try {
    // Neither Android nor Apple follows a redirect.
    const res = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    if (res.status !== 200) return `It answered ${res.status}.`
    if (!res.headers.get('content-type')?.startsWith('application/json'))
      return `Its type is ${res.headers.get('content-type')}, not application/json.`
    const same = JSON.stringify(await res.json()) === JSON.stringify(JSON.parse(wanted))
    return same ? null : 'It is not what this checkout would write. Deploy again.'
  } catch (error) {
    return `It could not be read: ${error instanceof Error ? error.message : error}`
  }
}
