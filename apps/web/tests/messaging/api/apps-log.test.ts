// @vitest-isolate
// Reads what is logged, and a logger already made by another file would write past it.
/** An app's key reaches no log line, though the Slack-style address holds it (`@rocketflare/shared/apps`). */
import {
  createTestEnv,
  json,
  request,
  setupTestDatabase,
} from '@rocketflare/kit-testkit/integration'
import { appKeySchema } from '@rocketflare/shared/apps/index'
import { afterEach, expect, it, vi } from 'vitest'
import { conversation } from './conversation'

const t = conversation(setupTestDatabase())
afterEach(() => {
  vi.restoreAllMocks()
})

const HOOKS = '/api/hooks/messaging/apps'

it('R2: the key is in no log line, answer or error', async () => {
  const lines: string[] = []
  for (const stream of [process.stdout, process.stderr])
    vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => {
      lines.push(String(chunk))
      return true
    })
  const { tenantId, owner, ann } = await t.workspace()
  const env = createTestEnv({ LOG_LEVEL: 'debug' } as never)
  const channel = await t.channel(tenantId, 'public', [ann], owner)
  const made = await t.call(
    owner,
    'POST',
    '/api/messaging/apps',
    { name: 'Deploys', channelIds: [channel] },
    env
  )
  const { key } = appKeySchema.parse(await json(made))

  const answers: string[] = []
  const send = async (path: string, body: string, headers: Record<string, string> = {}) => {
    const res = await request(
      `${HOOKS}${path}`,
      { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body },
      { env }
    )
    answers.push(await res.text())
  }
  const bearer = { Authorization: `Bearer ${key}` }
  await send(`/slack?key=${key}`, '{"text":"hi"}')
  await send(`/slack?key=${key}`, '{broken')
  await send('/v1/messages', '{"text":"hi"}', bearer)
  await send('/v1/messages', '{"text":"x","threadKey":"none"}', bearer)
  await send('/v1/messages', `{broken ${key}`, bearer)

  expect(lines.join('')).toContain(`${HOOKS}/slack`)
  for (const text of [...lines, ...answers])
    expect(text).not.toContain(key.slice('echoapp_'.length))
})
