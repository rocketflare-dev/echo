/**
 * Writes `generated.json`: threads close to those in `samples.ts`, and messages about them, by a model and not by
 * whoever wrote the questions. Run once; the file is kept, so that runs can be compared.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { createChatClient } from '../../../../packages/kit-ai/src/models/internal/client'
import { callStructuredTool } from '../../../../packages/kit-ai/src/tool-loop/agent-loop'
import { WORKERS_AI_FACTS_MODEL } from '../../../../packages/kit-contracts/src/ai/config'
import { PAST } from './samples'

const { getPlatformProxy } = createRequire(new URL('../../../web/package.json', import.meta.url))(
  'wrangler'
)
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-signals-'))
const configPath = path.join(dir, 'wrangler.toml')
fs.writeFileSync(
  configPath,
  'name = "chat-signals"\ncompatibility_date = "2026-11-01"\n[ai]\nbinding = "AI"\nremote = true\n'
)
const proxy = await getPlatformProxy({ configPath, persist: false, remoteBindings: true })
const chat = createChatClient({
  provider: 'workers_ai',
  ai: { run: (model: string, inputs: Record<string, unknown>) => proxy.env.AI.run(model, inputs) },
} as Parameters<typeof createChatClient>[0])

const schema = z.object({
  near_threads: z.array(z.array(z.string()).min(1).max(5)).max(6),
  answered: z.array(z.string()).max(4),
  not_answered: z.array(z.string()).max(4),
})
const out: { id: string; near: string[][]; answered: string[]; notAnswered: string[] }[] = []
const queue = [...PAST]
await Promise.all(
  Array.from({ length: 8 }, async () => {
    for (let p = queue.shift(); p; p = queue.shift()) {
      const past = p
      try {
        const got = await callStructuredTool(chat, {
          model: WORKERS_AI_FACTS_MODEL,
          maxTokens: 6000,
          system:
            'You write realistic, casual, invented workplace chat for testing software. The company is Harbourline, which makes software for freight companies. Vary the wording, length and tone; typos are fine. Never reuse the wording you are given.',
          messages: [
            {
              role: 'user',
              content: `This was said in ${past.channel} on ${past.day}:\n${past.lines.join('\n')}\n\nWrite:\n- near_threads: 4 other short threads (1 to 4 lines, each line "Name: text") that use much the same vocabulary but are about a DIFFERENT matter, customer, country or product, and do not state, repeat or contradict what the thread above says.\n- answered: 2 new messages by a colleague today whose question the thread above fully answers. One of them must not contain a question mark. Do not name the thread or repeat its key words where you can avoid it.\n- not_answered: 2 new messages by a colleague today that look as if the thread might answer them but it does not: another subject, a detail it leaves out, or what is happening right now.`,
            },
          ],
          tool: { name: 'submit', description: 'Submit all of it. Call exactly once.', schema },
          reasoning: 'light',
        })
        out.push({
          id: past.id,
          near: got.near_threads,
          answered: got.answered,
          notAnswered: got.not_answered,
        })
      } catch (error) {
        console.log('failed', past.id, String(error).slice(0, 120))
      }
    }
  })
)
await proxy.dispose()
fs.rmSync(dir, { recursive: true })
out.sort((a, b) => a.id.localeCompare(b.id))
fs.writeFileSync(new URL('generated.json', import.meta.url), `${JSON.stringify(out, null, 2)}\n`)
console.log(
  out.length,
  'threads,',
  out.flatMap(o => o.near).length,
  'near,',
  out.flatMap(o => [...o.answered, ...o.notAnswered]).length,
  'messages'
)
process.exit(0)
