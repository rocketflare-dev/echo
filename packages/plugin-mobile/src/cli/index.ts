/** `./cli`: what the app's CLI half runs. */
import { CliError, type CommandContext, neutralise } from '@rocketflare/kit-cli/plugins/api'
import { type Check, runChecks } from '../doctor/checks'
import { type Env, findRoot, readFacts } from '../doctor/facts'

export { runMobileLinks } from './links'
export { runMobilePreview } from './preview'

/**
 * `<cli> mobile doctor`: whether this checkout and this machine can build the native app. A failed
 * check is an answer, not an error: throwing would print a second document under `--json`.
 */
export async function runMobileDoctor(
  ctx: CommandContext,
  { cwd, env, release = false }: { cwd: string; env: Env; release?: boolean }
): Promise<boolean> {
  const root = findRoot(cwd)
  if (!root)
    throw new CliError('Run this inside the app: no pnpm-lock.yaml was found here or above')
  const checks = runChecks(await readFacts(root, env), { release })
  const failed = checks.filter(c => c.status === 'failed').length
  const unsigned = checks.some(c => c.status === 'warning')
  ctx.out.data({ ok: failed === 0, checks }, () => neutralise(report(checks)))
  ctx.out.text(
    failed > 0
      ? `\n${failed} of ${checks.length} checks failed.`
      : unsigned
        ? '\nReady for a debug build. A release needs every warning above fixed; check with --release.'
        : '\nReady to build.'
  )
  return failed === 0
}

const MARK = { ok: '✔', warning: '⚠', failed: '✖' } as const

export function report(checks: readonly Check[]): string {
  return checks
    .flatMap(({ title, status, problems }) => [
      `${MARK[status]} ${title}${status === 'warning' ? ' (warning: only a release needs this)' : ''}`,
      ...problems.flatMap(({ wrong, fix }) => [`    ${wrong}`, `    Fix: ${fix}`]),
    ])
    .join('\n')
}
