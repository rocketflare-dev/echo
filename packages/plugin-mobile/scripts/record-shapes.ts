/**
 * Records the client API's shapes at CLIENT_API_VERSION, after refusing a version that has not moved
 * far enough for what changed. To fold more changes into a version nobody has released yet, restore
 * the last released record from git first, so the step is measured from there.
 *
 * `--app`, from the root of an app: the same for the app's own routes and events, `apps/mobile/contract.ts`,
 * at the `api` of its `identity.ts`.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { AppIdentity } from '../src/contracts'
import { CLIENT_API_VERSION } from '../src/contracts/client-api'
import { type AppContract, appRecordProblem, appShapes } from '../src/testing/app-contract'
import { clientShapes } from '../src/testing/client-shapes'
import { type ShapeRecord, shapeChanges, shapeProblem, stepCovers } from '../src/testing/shapes'

const read = (file: string): ShapeRecord | null =>
  existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null

function write(file: string, { version, routes }: ShapeRecord, what: string) {
  writeFileSync(file, `${JSON.stringify({ version, routes }, null, 2)}\n`)
  // As Biome lays JSON out, where this repository lints the package; elsewhere it skips the file.
  spawnSync('pnpm', ['exec', 'biome', 'format', '--write', file], { stdio: 'ignore' })
  console.log(`Recorded ${Object.keys(routes).length} shapes at ${what} ${version}.`)
}

function recordPlugin(): string | null {
  const file = fileURLToPath(new URL('../src/contracts/client-api.shapes.json', import.meta.url))
  const routes = clientShapes()
  const record = read(file)
  if (
    record &&
    !stepCovers(record.version, CLIENT_API_VERSION, shapeChanges(record.routes, routes))
  )
    return shapeProblem(record, routes, CLIENT_API_VERSION)
  write(file, { version: CLIENT_API_VERSION, routes }, 'client API')
  return null
}

async function recordApp(): Promise<string | null> {
  const folder = path.resolve('apps/mobile')
  if (!existsSync(path.join(folder, 'contract.ts')))
    return `There is no ${path.join(folder, 'contract.ts')}. Run this from the root of the app.`
  const load = (name: string) => import(pathToFileURL(path.join(folder, name)).href)
  const { contract } = (await load('contract.ts')) as { contract: AppContract }
  const { identity } = (await load('identity.ts')) as { identity: AppIdentity }
  const file = path.join(folder, 'contract.shapes.json')
  const routes = appShapes(contract)
  const problem = appRecordProblem(read(file), routes, identity.api)
  if (problem || !identity.api) return problem
  write(file, { version: identity.api, routes }, "the app's own API")
  return null
}

const problem = process.argv.includes('--app') ? await recordApp() : recordPlugin()
if (problem) {
  console.error(problem)
  process.exitCode = 1
}
