/** Runs every file in `scenarios/`, and writes what they measured to `LOAD_OUT`. */
import { writeFileSync } from 'node:fs'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PROFILE } from './profiles'
import { type Metric, openWorld, type Scenario } from './world'

const scenarios = Object.values(
  import.meta.glob<Scenario>('./scenarios/*.ts', { eager: true, import: 'default' })
)
const wanted = (process.env.LOAD_ONLY ?? '').split(',').filter(Boolean)
const measured: (Pick<Scenario, 'id' | 'title' | 'about'> & { metrics: Metric[] })[] = []
let world: Awaited<ReturnType<typeof openWorld>>

beforeAll(async () => {
  world = await openWorld()
})

afterAll(() => {
  world?.close()
  if (!process.env.LOAD_OUT) return
  const run = { profile: PROFILE, size: world.size, scenarios: measured }
  writeFileSync(process.env.LOAD_OUT, `${JSON.stringify(run, null, 2)}\n`)
})

describe(`Echo at the size ${PROFILE}`, () => {
  it.each(scenarios.filter(s => !wanted.length || wanted.includes(s.id)))('$id', async scenario => {
    const { id, title, about } = scenario
    const metrics = await scenario.run(world)
    expect(metrics.every(m => Number.isFinite(m.value))).toBe(true)
    measured.push({
      id,
      title,
      about,
      metrics: metrics.map(m => ({ ...m, value: Math.round(m.value * 10) / 10 })),
    })
    for (const m of metrics)
      process.stdout.write(`  ${m.label}: ${Math.round(m.value * 10) / 10} ${m.unit}\n`)
  })
})
