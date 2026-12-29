// @vitest-isolate
/**
 * What becomes of the Slack token. By itself, with a registry of its own: it reads what is logged, and a logger
 * already made by another file would write past it.
 */
import { createTestEnv, setupTestDatabase } from '@rocketflare/kit-testkit/integration'
import { SLACK_REFUSED } from '@rocketflare/shared/custom-emoji/index'
import { afterEach, expect, it, vi } from 'vitest'
import { conversation } from './conversation'

const t = conversation(setupTestDatabase())
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const TOKEN = `xoxp-${'7'.repeat(24)}`

it('R3 the token reaches no log, answer or error', async () => {
  const lines: string[] = []
  for (const stream of [process.stdout, process.stderr])
    vi.spyOn(stream, 'write').mockImplementation((chunk: unknown) => {
      lines.push(String(chunk))
      return true
    })
  const { ann } = await t.workspace()
  const env = createTestEnv({ LOG_LEVEL: 'debug' } as never)
  const answers: string[] = []
  const ask = async (token = TOKEN) =>
    answers.push(
      await (await t.call(ann, 'POST', '/api/messaging/emoji/slack/list', { token }, env)).text()
    )
  for (const listing of [
    { ok: true, emoji: {} },
    { ok: false, error: 'invalid_auth' },
    new Error(`could not send Bearer ${TOKEN}`),
  ]) {
    vi.stubGlobal('fetch', async () => {
      if (listing instanceof Error) throw listing
      return Response.json(listing)
    })
    await ask()
  }
  // One that is not a token at all is not sent back either.
  await ask('not-a-token-secret')
  // The refusals were logged, so there is something to look through.
  expect(lines.join('')).toContain(SLACK_REFUSED)
  for (const text of [...lines, ...answers]) {
    expect(text).not.toContain(TOKEN)
    expect(text).not.toContain('not-a-token-secret')
  }
})
