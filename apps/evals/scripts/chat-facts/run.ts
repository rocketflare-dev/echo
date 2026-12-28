/**
 * The trial in docs/design/facts-from-chat.md: three ways of reading facts from chat, on the same
 * invented chats (`samples.ts`), with the live model and the kit's own prompt and checks.
 *
 *   cd apps/web && pnpm exec tsx ../evals/scripts/chat-facts/run.ts [--repeats 3] [--only id,id] [--verbose]
 *
 * It calls Workers AI through wrangler's sign-in, for about $0.30. No database: it measures the
 * reading, not what the kit then does about two documents that disagree.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { createClefClient } from '../../../../packages/kit-ai/src/decisions/clef'
import { sectionMessage } from '../../../../packages/kit-ai/src/knowledge/facts/internal/extract'
import { locateQuote } from '../../../../packages/kit-ai/src/knowledge/facts/quotes'
import { coerceFactValue } from '../../../../packages/kit-ai/src/knowledge/facts/values'
import { createChatClient } from '../../../../packages/kit-ai/src/models/internal/client'
import { CORE_PROMPT_REGISTRY } from '../../../../packages/kit-ai/src/prompts/internal/registry'
import { callStructuredTool } from '../../../../packages/kit-ai/src/tool-loop/agent-loop'
import {
  WORKERS_AI_DECISION_MODEL,
  WORKERS_AI_FACTS_MODEL,
} from '../../../../packages/kit-contracts/src/ai/config'
import { factValueSchema } from '../../../../packages/kit-contracts/src/ai/knowledge-facts'
import { factTypes } from '../../../web/src/ask-echo/server/facts'
import { type Fact, SAMPLES, type Sample } from './samples'

// The web app's: this package has none of its own.
const { getPlatformProxy } = createRequire(new URL('../../../web/package.json', import.meta.url))(
  'wrangler'
)

const flag = (name: string) => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? undefined : (process.argv[at + 1] ?? '')
}
const REPEATS = Number(flag('repeats') ?? 3)
const ONLY = flag('only')?.split(',')
const VERBOSE = process.argv.includes('--verbose')
const EVERY_MS = 650
/** Dollars a token: `packages/kit-contracts/src/ai/pricing.ts`. */
const PRICE = { in: 0.3e-6, out: 1.2e-6, clef: 0.24e-6 }
/** The messages a single one is read with. */
const AROUND = 6

const text = (what: string) => z.string().describe(what)
const DECISION = {
  type: 'ask-echo.decision',
  label: 'Decision',
  facts: z.object({
    decided: text('What was decided, in one short sentence, with the date it applies from if said'),
    decided_by: text('Who decided it'),
    decided_on: z.iso.date().describe('The day it was decided'),
    about: text('The customer, partner or project it is about, by name'),
  }),
}
const TYPES = [
  ...factTypes.filter(one => !('askedOnly' in one)),
  DECISION,
] as unknown as Parameters<typeof sectionMessage>[0]['types']

const CHAT_RULES = `

This document is a CHAT between colleagues at {{tenantName}}. Each line is "[time] Name: what they said".
- "I", "me" and "my" are the person named at the start of that line; "we" is {{tenantName}}. Give a
  person by the name on their line, never as "I".
- An answer takes its meaning from the question it answers: "yes" to "is it still for Kestrel?" states it.
- Only the last word counts. When a plan or a value changes, or somebody is corrected, report the final
  one alone.
- Leave out jokes, teasing, rumours, guesses, ideas, hopes, questions nobody answered, and work that is
  over within the day. Most chat holds no facts: an empty list is a good answer.
- A decision is something somebody settled for others to follow, and said so. A person's own errand, or a
  value that has a key of its own above, is not one. Name a decision by its subject in two to four words.
- A quote is from ONE line, without its time and name.`

const candidate = z.object({
  entityType: z.string(),
  entityName: z.string().min(1),
  aliases: z.array(z.string()).optional(),
  key: z.string(),
  value: z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(z.string())]),
  valueText: z.string().optional(),
  quote: z.string().describe('The exact passage of this section that states the fact'),
  confidence: z.number(),
  validFrom: z.string().nullish(),
  validTo: z.string().nullish(),
})
const submit = z.object({ facts: z.array(candidate).max(200) })

interface Read {
  type: string
  name: string
  key: string
  value: string
}
interface Tally {
  right: number
  wanted: number
  wrong: string[]
  missed: string[]
  dropped: number
  cost: number
  calls: number
  failed: number
}

let start = 0
/** One call begins every `EVERY_MS`: Workers AI refuses a burst for the rest of the minute. */
async function inTurn<T>(call: () => Promise<T>): Promise<T> {
  start = Math.max(start + EVERY_MS, Date.now())
  await new Promise(go => setTimeout(go, start - Date.now()))
  return call()
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-facts-'))
const configPath = path.join(dir, 'wrangler.toml')
fs.writeFileSync(
  configPath,
  'name = "chat-facts"\ncompatibility_date = "2026-11-01"\n[ai]\nbinding = "AI"\nremote = true\n'
)
const proxy = await getPlatformProxy({
  configPath,
  persist: false,
  remoteBindings: true,
})
const ai = {
  run: (model: string, inputs: Record<string, unknown>) => proxy.env.AI.run(model, inputs),
}
const chat = createChatClient({ provider: 'workers_ai', ai } as Parameters<
  typeof createChatClient
>[0])
const clef = createClefClient({ ai } as Parameters<typeof createClefClient>[0])

const fill = (s: string) =>
  s.replaceAll('{{tenantName}}', 'Harbourline').replaceAll('{{appName}}', 'Echo')
const KIT = CORE_PROMPT_REGISTRY['knowledge-extract'].defaultText

async function read(sample: Sample, body: string, system: string, tally: Tally): Promise<Read[]> {
  const written = new Date(`${sample.day}T12:00:00Z`)
  tally.calls++
  let candidates: z.infer<typeof candidate>[]
  try {
    const { facts } = await inTurn(() =>
      callStructuredTool(chat, {
        model: WORKERS_AI_FACTS_MODEL,
        maxTokens: 8192,
        system,
        messages: [
          {
            role: 'user',
            content: sectionMessage({
              title: `Chat in ${sample.channel}`,
              documentDate: written,
              section: { index: 0, text: body, headingPath: '' } as never,
              sectionCount: 1,
              types: TYPES,
              mentioned: [],
            }),
          },
        ],
        tool: {
          name: 'submit_facts',
          description:
            'Submit every fact this section states about the registered entity types. Call exactly once; an empty list when there are none.',
          schema: submit,
        },
        reasoning: 'light',
        onUsage: u => {
          tally.cost += u.inputTokens * PRICE.in + u.outputTokens * PRICE.out
        },
      })
    )
    candidates = facts
  } catch (err) {
    tally.failed++
    if (VERBOSE) console.log('  failed:', sample.id, String(err).slice(0, 160))
    return []
  }
  return candidates.flatMap(c => {
    const reg = TYPES.find(t => t.type === c.entityType.trim())
    const schema = reg && factValueSchema(reg, c.key.trim())
    if (!schema) {
      tally.dropped++
      return []
    }
    let value = coerceFactValue(schema, c.value, written)
    if (!value.ok && c.valueText) value = coerceFactValue(schema, c.valueText, written)
    if (!value.ok || !locateQuote(body, c.quote)) {
      tally.dropped++
      return []
    }
    return [
      {
        type: reg.type.split('.')[1] ?? '',
        name: c.entityName,
        key: c.key.trim(),
        value: String(value.value),
      },
    ]
  })
}

/** What each decision was called: two chats about one should give it one name. */
const decisions: string[] = []

const matches = (want: Fact, got: Read) =>
  want.type === got.type &&
  want.name.test(got.name) &&
  (typeof want.key === 'string' ? want.key === got.key : want.key.test(got.key)) &&
  want.value.test(got.value)
const say = (r: Read) => `${r.type} ${r.name} · ${r.key} = ${r.value}`

function score(sample: Sample, all: Read[], tally: Tally) {
  // A later value of one thing replaces an earlier one, as it would when kept.
  const got = [...new Map(all.map(r => [`${r.type}|${r.name.toLowerCase()}|${r.key}`, r])).values()]
  tally.wanted += sample.want.length
  for (const r of got) if (r.type === 'decision') decisions.push(`${sample.id}: ${r.name}`)
  for (const want of sample.want) {
    if (got.some(r => matches(want, r))) tally.right++
    else tally.missed.push(`${sample.id}: ${want.type} ${want.name} · ${want.key} = ${want.value}`)
  }
  for (const r of got)
    if (![...sample.want, ...(sample.also ?? [])].some(w => matches(w, r)))
      tally.wrong.push(`${sample.id}: ${say(r)}`)
}

const named = (lines: string[]) => lines.map(l => l.replace(/^(\d\d:\d\d) /, '[$1] ')).join('\n')
const bare = (lines: string[]) => lines.map(l => l.replace(/^\d\d:\d\d [^:]+: /, '')).join('\n\n')

const chatSystem = fill(KIT + CHAT_RULES)
const oneSystem = `${chatSystem}
- Report only what the LAST line states. The lines before it are there to explain it.`
const askedSystem = `${chatSystem}
- Somebody has asked for the last line to be remembered. Report what it settles, with the lines before it.`

const samples = SAMPLES.filter(s => !ONLY || ONLY.includes(s.id))
const tally = (): Tally => ({
  right: 0,
  wanted: 0,
  wrong: [],
  missed: [],
  dropped: 0,
  cost: 0,
  calls: 0,
  failed: 0,
})
const ways = {
  'pause, bodies alone (as indexed now)': tally(),
  'pause, names and times': tally(),
  'pause, filtered by Clef': tally(),
  'every message': tally(),
  'when asked': tally(),
}
const jobs: (() => Promise<void>)[] = []
const gate: string[] = []
const run = Array.from({ length: REPEATS }, (_, i) => i)

for (const s of samples) {
  const asked = inTurn(() =>
    clef.ask(
      {
        state: { channel: s.channel, chat: named(s.lines) },
        questions: {
          keep: {
            type: 'noul',
            instructions:
              'Does this chat between colleagues state something worth remembering in a month about a customer, partner, competitor, project or person, or a decision that was made?',
            criteria: {
              true: 'It settles or states a lasting fact: who is responsible, a status, a date, a price, a role, a decision',
              false:
                'Greetings, jokes, rumours, ideas nobody agreed, or a problem that is over the same day',
            },
          },
        },
      },
      { model: WORKERS_AI_DECISION_MODEL }
    )
  )
  for (const _ of run) {
    jobs.push(async () => {
      const t = ways['pause, bodies alone (as indexed now)']
      score(s, await read(s, bare(s.lines), fill(KIT), t), t)
    })
    jobs.push(async () => {
      const t = ways['pause, names and times']
      const mine = tally()
      const got = await read(s, named(s.lines), chatSystem, mine)
      t.cost += mine.cost
      t.calls += mine.calls
      t.failed += mine.failed
      t.dropped += mine.dropped
      score(s, got, t)
      const filtered = ways['pause, filtered by Clef']
      const answer = await asked
      const p = answer.answers.keep?.noul ?? 0
      if (_ === 0) {
        gate.push(`  ${p.toFixed(2)}  ${s.want.length ? 'keep' : 'skip'}  ${s.id}`)
      }
      filtered.cost += answer.usage.inputTokens * PRICE.clef
      if (p >= 0.5) {
        filtered.cost += mine.cost
        filtered.calls += mine.calls
        filtered.failed += mine.failed
        score(s, got, filtered)
      } else score(s, [], filtered)
    })
  }
  // Many calls and little variance between them: read once.
  jobs.push(async () => {
    const t = ways['every message']
    const got = await Promise.all(
      s.lines.map((_, i) =>
        read(s, named(s.lines.slice(Math.max(0, i - AROUND), i + 1)), oneSystem, t)
      )
    )
    score(s, got.flat(), t)
  })
  for (const _ of run)
    jobs.push(async () => {
      const t = ways['when asked']
      const got =
        s.ask === undefined ? [] : await read(s, named(s.lines.slice(0, s.ask + 1)), askedSystem, t)
      score(s, got, t)
    })
}

const started = Date.now()
try {
  await Promise.all(jobs.map(job => job()))
} finally {
  await proxy.dispose()
  fs.rmSync(dir, { recursive: true })
}
if (Object.values(ways).some(t => t.failed > 0))
  console.log('SOME CALLS FAILED: a failed reading counts as missed, so do not compare these.\n')
const messages = samples.reduce((n, s) => n + s.lines.length, 0)
console.log(
  `${samples.length} chats, ${messages} messages, ${REPEATS} readings each (every message: 1). ${Math.round((Date.now() - started) / 1000)} s\n`
)
for (const [name, t] of Object.entries(ways)) {
  const reads = name === 'every message' ? 1 : REPEATS
  const pct = (n: number, of: number) => `${of ? Math.round((n / of) * 100) : 100}%`
  console.log(
    `${name}\n  found ${t.right} of ${t.wanted} (${pct(t.right, t.wanted)}), wrong ${(t.wrong.length / reads).toFixed(1)} a reading, refused ${t.dropped}, failed ${t.failed}, calls ${(t.calls / reads).toFixed(0)}, $${(t.cost / reads / samples.length).toFixed(5)} a chat`
  )
}
console.log(`\nClef, yes at 0.50 or more:\n${gate.sort().reverse().join('\n')}`)
const counted = (list: string[]) =>
  [...list.reduce((m, x) => m.set(x, (m.get(x) ?? 0) + 1), new Map<string, number>())]
    .sort()
    .map(([x, n]) => `  ${n}× ${x}`)
    .join('\n')
for (const [name, t] of Object.entries(ways))
  if (VERBOSE) console.log(`\n== ${name}\nwrong\n${counted(t.wrong)}\nmissed\n${counted(t.missed)}`)
if (VERBOSE) console.log(`\n== names given to decisions\n${counted(decisions)}`)
process.exit(0)
