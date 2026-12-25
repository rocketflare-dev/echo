#!/usr/bin/env node
/**
 * `pnpm load`: measure Echo at the size of a profile, then draw docs/app/performance/index.html from the
 * saved runs.
 *
 *   pnpm load                          measure and print, against the last saved run; keeps nothing
 *   pnpm load --save "Shorter lock"    also keep the run, and redraw the page
 *   pnpm load --only send,fan-out      some scenarios (never saved: a run is compared whole)
 *   pnpm load --profile p500           another size (tests/messaging/load/profiles.ts)
 *   pnpm load --report                 only redraw the page
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { acquireTestLock, lockFile } from '../../../packages/kit-tools/src/gate/test-lock.mjs'
import { drawReport } from './load-report.mjs'

const WEB = path.resolve(import.meta.dirname, '..')
const ROOT = path.resolve(WEB, '../..')
const OUT = path.join(ROOT, 'docs/app/performance')
const RUNS = path.join(OUT, 'runs')
const PAGE = path.join(OUT, 'index.html')

const { values: flags } = parseArgs({
  options: {
    save: { type: 'string' },
    only: { type: 'string' },
    profile: { type: 'string', default: 'p500' },
    report: { type: 'boolean', default: false },
  },
})

function fail(message) {
  console.error(`✖ pnpm load: ${message}`)
  process.exit(1)
}
const git = (...args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' }).stdout.trim()

/** Oldest first: a run's file is named for when it was made. */
const savedRuns = () =>
  readdirSync(RUNS)
    .filter(name => name.endsWith('.json'))
    .sort()
    .map(name => JSON.parse(readFileSync(path.join(RUNS, name), 'utf8')))

async function draw() {
  const { review } = await import(path.join(OUT, 'review.mjs'))
  writeFileSync(PAGE, drawReport(savedRuns(), review))
  console.log(`\n${path.relative(process.cwd(), PAGE)} is up to date`)
}

if (flags.report) {
  await draw()
  process.exit(0)
}
if (flags.save === '') fail('--save needs a name for the run')
if (flags.save && flags.only) fail('a saved run has every scenario: leave out --only')
if (!existsSync(path.join(WEB, '.env.test'))) fail('no apps/web/.env.test')

const envText = readFileSync(path.join(WEB, '.env.test'), 'utf8')
const port = Number(/^DATABASE_URL=\S*?:(\d+)\//m.exec(envText)?.[1] ?? 5433)
const lock = await acquireTestLock({
  file: lockFile(port),
  checkout: ROOT,
  command: 'pnpm load',
  wait: true,
})
if ('error' in lock) fail(lock.error)

const answers = () =>
  new Promise(resolve => {
    const socket = net.connect(port, '127.0.0.1')
    socket.once('connect', () => resolve(true)).once('error', () => resolve(false))
    socket.once('close', () => socket.destroy())
    setTimeout(() => socket.destroy(), 1000)
  })
// Another checkout's test Postgres on the same port serves as well.
if (!(await answers())) {
  const up = spawnSync('pnpm', ['test:db:up', '--wait'], { cwd: WEB, stdio: 'inherit' })
  if (up.status !== 0) fail('the test database did not start (is Docker running?)')
}

const scratch = mkdtempSync(path.join(os.tmpdir(), 'echo-load-'))
const file = path.join(scratch, 'run.json')
const at = new Date().toISOString()
const dirty = git('status', '--porcelain', '--', 'apps', 'packages') !== ''
const ran = spawnSync(
  'pnpm',
  ['exec', 'dotenv', '-e', '.env.test', '--', 'vitest', 'run', '--config', 'vitest.load.config.ts'],
  {
    cwd: WEB,
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'test',
      LOAD_PROFILE: flags.profile,
      LOAD_ONLY: flags.only ?? '',
      LOAD_OUT: file,
    },
  }
)
if (ran.status !== 0) fail('a scenario failed, so nothing is kept')
const run = {
  at,
  label: flags.save ?? 'This run',
  commit: git('rev-parse', '--short', 'HEAD') + (dirty ? ', with changes' : ''),
  machine: os.cpus()[0]?.model ?? '',
  ...JSON.parse(readFileSync(file, 'utf8')),
}
rmSync(scratch, { recursive: true })

const last = savedRuns().findLast(saved => saved.profile === run.profile)
if (last) {
  const before = new Map(last.scenarios.flatMap(s => s.metrics.map(m => [m.key, m.value])))
  console.log(`\nAgainst "${last.label}":`)
  for (const m of run.scenarios.flatMap(s => s.metrics))
    if (before.has(m.key))
      console.log(`  ${m.label}: ${before.get(m.key)} → ${m.value} ${m.unit}`.trimEnd())
}
if (flags.save) {
  const slug = flags.save
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const name = `${at.slice(0, 16).replace(':', '')}-${slug}.json`
  writeFileSync(path.join(RUNS, name), `${JSON.stringify(run, null, 2)}\n`)
  await draw()
}
