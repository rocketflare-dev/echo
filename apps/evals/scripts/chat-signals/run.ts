/**
 * The trial in docs/design/signals-from-chat.md, on invented chats (`samples.ts`) with the live models:
 *
 *   cd apps/web && pnpm exec tsx ../evals/scripts/chat-signals/run.ts answers|asked|facts|funnel|lines|decided|over|settled|replaces|words [--hard] [--top 12] [--model clef-flash] [--verbose]
 *
 * answers: a question said before, and the line that answered it. lines: promises and open questions from one
 * reading of a stretch. decided: whether a message is a decision, or a question, as it is sent. over: until when it holds. replaces: which earlier decision a new one replaces. No text is written by a model in any of them.
 * facts: `funnel` where the answer is a kept fact, and how near in meaning the right one and the wrong ones are.
 * It calls Workers AI through wrangler's sign-in, for a cent or so.
 */
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { z } from 'zod'
import { createClefClient } from '../../../../packages/kit-ai/src/decisions/clef'
import { createChatClient } from '../../../../packages/kit-ai/src/models/internal/client'
import { callStructuredTool } from '../../../../packages/kit-ai/src/tool-loop/agent-loop'
import { WORKERS_AI_CHAT_MODEL } from '../../../../packages/kit-contracts/src/ai/config'
import type { DecisionQuestion } from '../../../../packages/kit-contracts/src/ai/internal/decisions'
import { lastDayOf } from '../../../web/src/messaging/server/decisions/last-day'
import { earlierAnswerPrompt } from '../../../web/src/messaging/server/earlier-answers/prompt'
import {
  afterVerdict,
  firstLook,
  firstOf,
  SAYS,
  SAYS_MIN,
  SETTLES,
  VERDICT,
  type Verdict,
} from '../../../web/src/messaging/server/earlier-answers/steps'
import {
  ASKED,
  BAD_WORDS,
  DECIDED,
  FACT_QUESTIONS,
  FACTS,
  INCOMING,
  type Incoming,
  KEPT,
  type Kind,
  LAST_DAYS,
  NEW,
  PAST,
  type Past,
  SETTLED,
  STRETCHES,
} from './samples'

const { getPlatformProxy } = createRequire(new URL('../../../web/package.json', import.meta.url))(
  'wrangler'
)
const what = process.argv[2]
const at = process.argv.indexOf('--model')
const MODEL = `@cf/cloudflare/${at < 0 ? 'clef' : process.argv[at + 1]}`
/** `lines --short`: what each kind means is said once, not for every line. */
const SHORT = process.argv.includes('--short')
const VERBOSE = process.argv.includes('--verbose')
const EVERY_MS = what === 'decided' ? 60 : 300

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chat-signals-'))
const configPath = path.join(dir, 'wrangler.toml')
fs.writeFileSync(
  configPath,
  'name = "chat-signals"\ncompatibility_date = "2026-11-01"\n[ai]\nbinding = "AI"\nremote = true\n'
)
const proxy = await getPlatformProxy({ configPath, persist: false, remoteBindings: true })
const ai = {
  run: (model: string, inputs: Record<string, unknown>) => proxy.env.AI.run(model, inputs),
}
const clef = createClefClient({ ai } as Parameters<typeof createClefClient>[0])

const spent = { calls: 0, tokens: 0, cost: 0, ms: [] as number[], failed: 0 }
let start = 0
async function ask(state: unknown, questions: Record<string, DecisionQuestion>, model = MODEL) {
  start = Math.max(start + EVERY_MS, Date.now())
  await new Promise(go => setTimeout(go, start - Date.now()))
  const began = Date.now()
  try {
    const { answers, usage } = await clef.ask({ state, questions }, { model })
    spent.calls++
    spent.tokens += usage.inputTokens
    spent.cost += usage.inputTokens * (model.endsWith('flash') ? 0.038e-6 : 0.24e-6)
    spent.ms.push(Date.now() - began)
    return answers
  } catch (error) {
    spent.failed++
    console.log('FAILED', String(error).slice(0, 200))
    return null
  }
}
async function embed(text: string[]): Promise<number[][]> {
  const parts = Array.from({ length: Math.ceil(text.length / 50) }, (_, i) =>
    text.slice(i * 50, i * 50 + 50)
  )
  return (
    await Promise.all(
      parts.map(async part => (await ai.run('@cf/baai/bge-m3', { text: part })).data)
    )
  ).flat()
}
const cosine = (a: number[], b: number[]) => {
  let dot = 0
  let x = 0
  let y = 0
  a.forEach((v, i) => {
    const w = b[i] ?? 0
    dot += v * w
    x += v * v
    y += w * w
  })
  return dot / Math.sqrt(x * y)
}
const pct = (n: number, of: number) => `${n}/${of} (${of ? Math.round((100 * n) / of) : 100}%)`
const said = (n: number) => (n % 2 ? 'kept back' : 'tuned on')

const easy = { past: PAST, incoming: INCOMING }
interface Generated {
  id: string
  near: string[][]
  answered: string[]
  notAnswered: string[]
}
/** `--hard`: messages a model wrote, among its near-duplicates too. The line is not judged, only the thread. */
function hard(): { past: Past[]; incoming: Incoming[] } {
  const made: Generated[] = JSON.parse(
    fs.readFileSync(new URL('generated.json', import.meta.url), 'utf8')
  )
  const of = (id: string) => PAST.find(p => p.id === id) as Past
  // The model sometimes put a speaker's name first, which no message has.
  const clean = (text: string) => text.replace(/^[A-Z]\p{L}+: /u, '')
  return {
    past: [
      ...PAST,
      ...made.flatMap(g => g.near.map((lines, i) => ({ ...of(g.id), id: `${g.id}~${i}`, lines }))),
    ],
    incoming: made.flatMap(g => [
      ...g.answered.map(text => ({
        channel: of(g.id).channel,
        text: clean(text),
        want: { past: g.id, line: 0 },
        why: 'generated',
      })),
      ...g.notAnswered.map(text => ({
        channel: of(g.id).channel,
        text: clean(text),
        want: null,
        why: `near ${g.id}`,
      })),
    ]),
  }
}

async function answers() {
  const TOP = 4
  const { past: PAST, incoming: INCOMING } = process.argv.includes('--hard') ? hard() : easy
  const past = await embed(PAST.map(p => p.lines.join('\n')))
  const asked = await embed(INCOMING.map(m => m.text))
  const rows = await Promise.all(
    INCOMING.map(async (m, n) => {
      const near = PAST.map((p, i) => ({ p, score: cosine(asked[n] ?? [], past[i] ?? []) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, TOP)
      const lines = Object.fromEntries(
        near.flatMap(({ p }, i) =>
          p.lines.map((line, j) => [`t${i}_l${j}`, `${p.day}, ${p.channel}. ${line}`])
        )
      )
      const got = await ask(
        {
          new_message: { day: '2026-12-28', channel: m.channel, text: m.text },
          earlier_threads: near.map(({ p }) => ({
            day: p.day,
            channel: p.channel,
            lines: p.lines,
          })),
        },
        {
          wants: {
            type: 'noul',
            instructions:
              'Does the new message want a piece of information that a colleague could give from what they know?',
            criteria: {
              true: 'It asks, in any wording or language, how something works, what a rule or a value is, who is responsible, where something is, or whether something is allowed',
              false:
                'It tells something, asks someone to do a task, asks for opinions, is small talk or a joke, or asks what is happening right now',
            },
          },
          line: {
            type: 'choice',
            instructions:
              'Which earlier line gives the answer the new message needs? The subject must be the same: the same customer, country, product or rule. Where two lines disagree, the later day counts.',
            criteria: {
              none: 'No earlier line answers it: they are about something else, only near the subject, only ask, or tell of an event that is over',
              ...lines,
            },
          },
        }
      )
      const p = got?.line?.probabilities ?? {}
      const best = Object.entries(p)
        .filter(([k]) => k !== 'none')
        .sort((a, b) => b[1] - a[1])[0]
      const [, i = 0, j = 0] = (/^t(\d+)_l(\d+)$/.exec(best?.[0] ?? '') ?? []).map(Number)
      const thread = near[i]?.p
      return {
        m,
        n,
        near,
        wants: got?.wants?.noul ?? 0,
        some: 1 - (p.none ?? 1),
        best: best?.[1] ?? 0,
        thread: thread?.id ?? '',
        line: j,
        text: thread?.lines[j] ?? '',
        found: m.want ? near.findIndex(x => x.p.id === m.want?.past) : -1,
      }
    })
  )
  const wanted = rows.filter(r => r.m.want)
  console.log(
    `\nSearch by meaning: right thread first ${pct(wanted.filter(r => r.found === 0).length, wanted.length)}, in the first ${TOP} ${pct(wanted.filter(r => r.found >= 0).length, wanted.length)}`
  )
  const mark = rows.filter(r => /[?？]/.test(r.m.text))
  console.log(
    `A question mark alone: ${mark.length} of ${rows.length} messages go on, and ${pct(wanted.filter(r => !/[?？]/.test(r.m.text)).length, wanted.length)} of those with an answer are lost`
  )
  const top = (r: (typeof rows)[number]) => r.near[0]?.score ?? 0
  for (const cut of [0.45, 0.5, 0.55, 0.6])
    console.log(
      `Nearest at ${cut} or more: ${pct(rows.filter(r => top(r) >= cut).length, rows.length)} go on, of those with an answer ${pct(wanted.filter(r => top(r) >= cut).length, wanted.length)}`
    )
  for (const half of [0, 1]) {
    const mine = rows.filter(r => r.n % 2 === half)
    console.log(
      `\n${said(half)}: ${mine.filter(r => r.m.want).length} with an answer, ${mine.filter(r => !r.m.want).length} without`
    )
    for (const [w, s] of [
      [0, 0.5],
      [0.5, 0.5],
      [0.5, 0.7],
      [0.5, 0.8],
      [0.5, 0.9],
    ] as const) {
      const shown = mine.filter(r => r.wants >= w && r.some >= s)
      const right = shown.filter(r => r.m.want?.past === r.thread)
      const exact = right.filter(r => r.m.want?.line === r.line)
      console.log(
        `  wants ≥ ${w}, answer ≥ ${s}: shown right ${pct(right.length, mine.filter(r => r.m.want).length)} (the very line ${exact.length}), shown wrongly ${shown.length - right.length}`
      )
    }
  }
  if (VERBOSE)
    for (const r of rows) {
      const show = r.wants >= 0.5 && r.some >= 0.7
      const ok = show ? r.m.want?.past === r.thread : !r.m.want
      if (!ok || (show && r.m.want?.line !== r.line))
        console.log(
          `  ${ok ? 'line ' : show ? 'WRONG' : 'miss '} [${said(r.n)}] wants ${r.wants.toFixed(2)} answer ${r.some.toFixed(2)} | ${r.m.text} (${r.m.why}) → ${r.text}`
        )
    }
}

const kept = (): { past: Past[]; incoming: Incoming[] } => ({
  past: Object.entries(FACTS).map(([id, words]) => ({
    id,
    channel: 'What the workspace keeps',
    day: '2026-11-20',
    lines: [words],
  })),
  incoming: FACT_QUESTIONS.map(([text, past]) => ({
    channel: '#general',
    text,
    want: past === null ? null : { past, line: 0 },
    why: 'nothing kept says it',
  })),
})

/** The same in three steps, each only for what passed the one before: a small check, the choice, a second look. */
const TRIED = 3
/** `a|b`: either is right. */
const is = (m: Incoming, id?: string) => m.want?.past.split('|').includes(id ?? '') ?? false
/** `answerInWords` in apps/web/src/messaging/server/earlier-answers/words.ts, with the model a workspace on Cloudflare has by default. */
async function words() {
  const writer = createChatClient({ provider: 'workers_ai', ai } as Parameters<
    typeof createChatClient
  >[0])
  const system = earlierAnswerPrompt.defaultText
    .replace('{{appName}}', 'Echo')
    .replace('{{tenantName}}', 'Acme')
  const took: number[] = []
  const written = { in: 0, out: 0, failed: 0, empty: 0 }
  /** The app's own check, on what comes after the "No,". */
  const faithful = async (lines: string[], answer: string, verdict: Verdict) => {
    const sentence = answer && !answer.includes('</') ? afterVerdict(answer, verdict) : null
    const got = sentence ? await ask({ source: lines, sentence }, SAYS) : null
    return got?.says?.probabilities?.same ?? 0
  }
  const facts = kept()
  const all = [facts, easy].flatMap(({ past, incoming }) =>
    incoming.flatMap(m => {
      const from = past.find(p => is(m, p.id))
      return from ? [{ m, from }] : []
    })
  )
  const rows = await Promise.all(
    all.map(async ({ m, from }, i) => {
      await new Promise(go => setTimeout(go, i * 400))
      const source = { day: from.day, lines: from.lines }
      const settled = await ask(
        {
          new_message: m.text,
          today: '2026-12-28',
          earlier_thread: { day: from.day, channel: from.channel, lines: from.lines },
        },
        VERDICT
      )
      const { yes = 0, no = 0 } = settled?.verdict?.probabilities ?? {}
      const verdict: Verdict = Math.max(no, yes) < 0.5 ? 'neither' : no > yes ? 'no' : 'yes'
      const began = Date.now()
      let answer = ''
      try {
        answer = (
          await firstOf(() =>
            callStructuredTool(writer, {
              model: WORKERS_AI_CHAT_MODEL,
              system,
              messages: [
                { role: 'user', content: JSON.stringify({ question: m.text, verdict, source }) },
              ],
              tool: {
                name: 'submit_answer',
                description: 'Submit the answer.',
                schema: z.object({ answer: z.string() }),
              },
              reasoning: 'light',
              temperature: 0,
              onUsage: usage => {
                written.in += usage.inputTokens
                written.out += usage.outputTokens
              },
            })
          )
        ).answer.trim()
      } catch (error) {
        written.failed++
        console.log('FAILED', String(error).slice(0, 160))
      }
      const ms = Date.now() - began
      took.push(ms)
      return { m, verdict, answer, ms, sure: await faithful(source.lines, answer, verdict) }
    })
  )
  for (const r of rows)
    console.log(
      `  ${r.sure.toFixed(2)} ${r.ms} ms ${r.verdict}: ${r.m.text}\n        ${r.answer || '(empty)'}`
    )
  took.sort((a, b) => a - b)
  console.log(
    `${rows.length} answers, ${rows.filter(r => r.sure >= SAYS_MIN).length} pass at ${SAYS_MIN}, ${rows.filter(r => !r.answer).length} empty. Median ${took[took.length >> 1]} ms, nine in ten under ${took[Math.floor(took.length * 0.9)]} ms, ${Math.round(written.in / rows.length)} tokens in and ${Math.round(written.out / rows.length)} out each`
  )
  const bad = await Promise.all(
    BAD_WORDS.map(async ([question, line, answer, verdict]) => ({
      question,
      answer,
      sure: await faithful([line], answer, verdict),
    }))
  )
  for (const b of bad) console.log(`  bad ${b.sure.toFixed(2)} ${b.question} → ${b.answer}`)
  console.log(
    `${bad.filter(b => b.sure >= SAYS_MIN).length} of ${bad.length} bad sentences pass at ${SAYS_MIN}`
  )
}

async function funnel() {
  const n = process.argv.indexOf('--top')
  const TOP = n < 0 ? 12 : Number(process.argv[n + 1])
  const { past, incoming } =
    what === 'facts' ? kept() : process.argv.includes('--hard') ? hard() : easy
  const [pastAt, askedAt] = await Promise.all([
    embed(past.map(p => p.lines.join('\n'))),
    embed(incoming.map(m => m.text)),
  ])
  const passed = { wants: 0, chosen: 0 }
  if (what === 'facts') {
    const scores = incoming.map((m, i) => ({
      m,
      right: past.map((p, j) => (is(m, p.id) ? cosine(askedAt[i] ?? [], pastAt[j] ?? []) : 0)),
      best: Math.max(...past.map((_, j) => cosine(askedAt[i] ?? [], pastAt[j] ?? []))),
    }))
    const list = (n: number[]) =>
      n
        .sort((a, b) => a - b)
        .map(x => x.toFixed(2))
        .join(' ')
    console.log(
      'right fact, how near:',
      list(scores.filter(x => x.m.want).map(x => Math.max(...x.right)))
    )
    console.log('nearest where none answers:', list(scores.filter(x => !x.m.want).map(x => x.best)))
  }
  const rows = await Promise.all(
    incoming.map(async (m, i) => {
      const near = past
        .map((p, j) => ({ p, score: cosine(askedAt[i] ?? [], pastAt[j] ?? []) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, TOP)
      const found = m.want ? near.findIndex(x => is(m, x.p.id)) >= 0 : false
      const miss = {
        m,
        i,
        found,
        wants: 0,
        some: 0,
        tried: [] as { thread: Past; line: number; sure: number; denies: number }[],
      }
      const first = await ask(
        { message: m.text },
        {
          wants: {
            type: 'noul',
            instructions:
              'Does the person writing this message need a piece of information that a colleague could give from what they know?',
            criteria: {
              true: 'They ask, or say they do not know, how something works, what a rule or a value is, who is responsible, where something is, or whether something is allowed',
              false:
                'They tell something, ask someone to do a task, ask for opinions, make small talk or a joke, or ask what is happening right now',
            },
          },
        }
      )
      const wants = first?.wants?.noul ?? 0
      if (wants < 0.4) return { ...miss, wants }
      passed.wants++
      const got = await ask(
        { new_message: { channel: m.channel, text: m.text } },
        {
          line: {
            type: 'choice',
            instructions:
              'Which earlier line gives the answer the new message needs? The subject must be the same: the same customer, country, product or rule. Where two lines disagree, the later day counts.',
            criteria: {
              none: 'No earlier line answers it: they are about something else, only near the subject, only ask, or tell of an event that is over',
              ...Object.fromEntries(
                near.flatMap(({ p }, t) =>
                  p.lines.map((line, l) => [
                    `t${t}_l${l}`,
                    `${p.day}. ${l ? `After "${p.lines[l - 1]}": ` : ''}${line}`,
                  ])
                )
              ),
            },
          },
        }
      )
      const p = got?.line?.probabilities ?? {}
      const some = 1 - (p.none ?? 1)
      if (some < 0.2 && what !== 'facts') return { ...miss, wants, some }
      passed.chosen++
      // The likeliest line of each of the likeliest threads: the nearest is at times about the other name in the question.
      const best = new Map<number, number>()
      for (const [key] of Object.entries(p).sort((a, b) => b[1] - a[1])) {
        const [, t, l] = /^t(\d+)_l(\d+)$/.exec(key) ?? []
        if (t && !best.has(Number(t)) && best.size < (what === 'facts' ? 2 : TRIED))
          best.set(Number(t), Number(l))
      }
      const tried = await Promise.all(
        [...best].map(async ([t, line]) => {
          const thread = near[t]?.p as Past
          const state = {
            new_message: m.text,
            today: '2026-12-28',
            earlier_thread: { day: thread.day, channel: thread.channel, lines: thread.lines },
          }
          const [settles, said] = await Promise.all([ask(state, SETTLES), ask(state, VERDICT)])
          return {
            thread,
            line,
            sure: settles?.sure?.noul ?? 0,
            denies: said?.verdict?.probabilities?.no ?? 0,
          }
        })
      )
      if (VERBOSE && (what === 'facts' || tried.some(x => x.denies >= 0.5)))
        console.log(
          `  ${m.text} [${m.want?.past ?? 'none'}] some ${some.toFixed(2)}: ${tried.map(x => `${x.thread.id} ${x.sure.toFixed(2)}/${x.denies.toFixed(2)}`).join(', ')}`
        )
      return { ...miss, wants, some, tried }
    })
  )
  const wanted = rows.filter(r => r.m.want)
  console.log(
    `\n${past.length} threads. Right one in the first ${TOP}: ${pct(wanted.filter(r => r.found).length, wanted.length)}. Of ${rows.length} messages ${passed.wants} went to the choice, ${passed.chosen} to the second look`
  )
  // As `levelOf` in apps/web/src/messaging/server/earlier-answers/steps.ts.
  for (const [name, some, sure, no] of [
    ['careful', 0.5, 0.85, 0.8],
    ['balanced', 0.5, 0.7, 0.6],
    ['eager', 0.35, 0.5, 0.5],
  ] as const) {
    const shown = rows.map(r => ({
      r,
      one: r.tried.find(x => (r.some >= some && x.sure >= sure) || x.denies >= no),
    }))
    for (const half of [0, 1]) {
      const mine = shown.filter(x => x.r.i % 2 === half)
      const right = mine.filter(x => x.one && is(x.r.m, x.one.thread.id)).length
      console.log(
        `  ${name}, ${said(half)}: shown right ${pct(right, mine.filter(x => x.r.m.want).length)}, shown wrongly ${mine.filter(x => x.one).length - right} of ${mine.length}`
      )
    }
    if (!VERBOSE) continue
    for (const { r, one } of shown) {
      const how = `some ${r.some.toFixed(2)} sure ${one?.sure.toFixed(2)} no ${one?.denies.toFixed(2)}`
      if (one && !is(r.m, one.thread.id))
        console.log(`    WRONG ${name} ${how} ${r.m.text} (${r.m.why}) → ${one.thread.id}`)
      else if (r.m.want && !one)
        console.log(`    miss ${name} some ${r.some.toFixed(2)} ${r.m.text}`)
    }
  }
}

const KINDS: Record<Exclude<Kind, 'decision'>, string> = {
  promise:
    'Does the person speaking say in this line that they themselves will do a task? Not an offer in general, a wish, or agreeing with a thumbs up.',
  open: 'Does this line ask a question about work, or ask somebody to do something for work, that no later line in this chat answers or says is done? Asking something back is not an answer. Not small talk, and not an idea put as a question.',
}
async function lines() {
  const tally = Object.fromEntries(
    Object.keys(KINDS).map(k => [k, { right: 0, want: 0, wrong: 0 }])
  )
  const notes: string[] = []
  await Promise.all(
    STRETCHES.map(async s => {
      const got = await ask(
        {
          ...(SHORT && { meanings: KINDS }),
          channel: s.channel,
          chat: s.lines.map((line, i) => ({ line: i + 1, said: line })),
        },
        Object.fromEntries(
          s.lines.flatMap((_, i) =>
            Object.entries(KINDS).map(([kind, words]) => [
              `${kind}_${i}`,
              {
                type: 'noul' as const,
                instructions: SHORT
                  ? `Is line ${i + 1} a yes for "${kind}", as its meaning says?`
                  : `Line ${i + 1}. ${words}`,
              },
            ])
          )
        )
      )
      for (const kind of Object.keys(KINDS) as (keyof typeof KINDS)[])
        s.lines.forEach((line, i) => {
          const p = got?.[`${kind}_${i}`]?.noul ?? 0
          const want = s.want[kind]?.includes(i) ?? false
          const one = tally[kind]
          if (!one) return
          if (want) one.want++
          if (p >= 0.7 && want) one.right++
          if (p >= 0.7 && !want) one.wrong++
          if (p >= 0.7 !== want)
            notes.push(`  ${want ? 'miss ' : 'WRONG'} ${kind} ${p.toFixed(2)} ${s.id}: ${line}`)
        })
    })
  )
  const count = STRETCHES.reduce((n, s) => n + s.lines.length, 0)
  console.log(`\n${STRETCHES.length} stretches, ${count} lines, one call each`)
  for (const [kind, one] of Object.entries(tally))
    console.log(`  ${kind}: found ${pct(one.right, one.want)}, wrong ${one.wrong}`)
  if (VERBOSE) console.log(notes.sort().join('\n'))
}

/**
 * The look at each message as it is sent, by the app's own `firstLook`: a decision, and a question. `after chatter`: with somebody's
 * unrelated question said just before, which is how a busy channel looks.
 */
async function decided() {
  const chatter = [
    'Sam: When is the team retreat?',
    'Mia: who has the login for the printer?',
    'Leo: Is ben working at lovable?',
  ]
  const look = async (line: string, before: string[]) => {
    let sure = { asks: 0, decides: 0 }
    const got = await firstLook(
      async ({ state, questions }) => {
        const answers = await ask(state, questions)
        sure = { asks: answers?.wants?.noul ?? 0, decides: answers?.decides?.noul ?? 0 }
        return answers
      },
      { from: line.split(':')[0], text: line.replace(/^\p{L}+: /u, ''), before },
      { asks: true, decides: true }
    )
    return { got, sure }
  }
  /** Another model is sure in its own way, so each is shown at more limits than the app's. */
  const at = (limits: number[], all: { want: boolean; sure: number }[]) =>
    limits
      .map(limit => {
        const passed = all.filter(one => one.sure >= limit)
        const right = passed.filter(one => one.want).length
        return `${limit}: ${right} right, ${passed.length - right} wrong`
      })
      .join(' | ')
  const lines = [
    ...DECIDED.map(one => ({
      set: 'written for this',
      before: one.lines.slice(0, -1),
      line: one.lines.at(-1) ?? '',
      want: one.want,
    })),
    ...STRETCHES.flatMap(one =>
      one.lines.map((line, i) => ({
        set: 'the stretches',
        before: one.lines.slice(Math.max(0, i - 3), i),
        line,
        want: one.want.decision?.includes(i) ?? false,
      }))
    ),
  ]
  for (const how of ['As said', 'After chatter']) {
    const extra = how === 'After chatter'
    const before = (own: string[], n: number) =>
      extra ? [chatter[n % chatter.length] ?? '', ...own].slice(-3) : own
    const found = await Promise.all(
      lines.map(async (one, n) => {
        const { got, sure } = await look(one.line, before(one.before, n))
        return { ...one, got: got.decides, sure: sure.decides }
      })
    )
    const questions = await Promise.all(
      INCOMING.map(async (one, n) => {
        const { got, sure } = await look(`Ann: ${one.text}`, before([], n))
        return { want: !!one.want, got: got.asks, sure: sure.asks }
      })
    )
    console.log(`\n${how}`)
    for (const set of new Set(lines.map(one => one.set))) {
      const mine = found.filter(one => one.set === set)
      const wanted = mine.filter(one => one.want)
      console.log(
        `  decisions, ${set}: found ${pct(wanted.filter(one => one.got).length, wanted.length)}, wrong ${mine.filter(one => one.got && !one.want).length} of ${mine.length - wanted.length}`
      )
    }
    const wanted = questions.filter(one => one.want)
    console.log(
      `  questions: kept ${pct(wanted.filter(one => one.got).length, wanted.length)}, ${questions.filter(one => one.got && !one.want).length} of ${questions.length - wanted.length} others go on`
    )
    console.log(`  decisions at ${at([0.3, 0.4, 0.5, 0.6, 0.7, 0.8], found)}`)
    console.log(`  questions at ${at([0.2, 0.3, 0.4, 0.5, 0.6], questions)}`)
    for (const one of found)
      if (one.got !== one.want) console.log(`  ${one.want ? 'miss ' : 'WRONG'} ${one.line}`)
  }
}

/** The day after which a decision is over, by the app's own `lastDayOf`. */
async function over() {
  const at = new Date('2026-12-29T10:00:00Z')
  const got = await Promise.all(
    LAST_DAYS.map(({ text, before = [], place }) =>
      lastDayOf(({ state, questions }) => ask(state, questions), { text, before, at }, place)
    )
  )
  const all = LAST_DAYS.map((one, n) => ({ ...one, got: got[n] ?? null }))
  const plans = all.filter(one => one.want)
  console.log(
    `\nThe right day: ${pct(plans.filter(one => one.got === one.want).length, plans.length)}`
  )
  console.log(
    `A wrong day: ${all.filter(one => one.got && one.got !== one.want).length} of ${all.length}`
  )
  for (const one of all)
    if (one.got !== one.want) console.log(`  ${one.text} → ${one.got}, wanted ${one.want}`)
}

/** `done` and `answered`, in the words of the app's `noticing/questions.ts`. */
async function settled() {
  const words = {
    done: 'The person speaking said in this line that they would do a task. Does a later line in this chat say that it is done?',
    answered: KINDS.open,
  }
  let right = 0
  await Promise.all(
    SETTLED.map(async one => {
      const got = await ask(
        {
          channel: '#team',
          chat: one.lines.map((said, i) => ({ line: i + 1, at: `2026-12-28 1${i}:05`, said })),
        },
        { it: { type: 'noul', instructions: `Line 1. ${words[one.kind]}` } }
      )
      const p = got?.it?.noul ?? 0
      const yes = one.kind === 'done' ? p >= 0.7 : p < 0.5
      if (yes === one.want) right++
      console.log(
        `  ${yes === one.want ? 'ok   ' : one.want ? 'miss ' : 'WRONG'} ${one.kind} ${p.toFixed(2)} ${one.lines.join(' / ')}`
      )
    })
  )
  console.log(`\nSettled or not: ${pct(right, SETTLED.length)}`)
}

/** Is something asked and still open? A request counts as a question does. */
async function asked() {
  let right = 0
  await Promise.all(
    ASKED.map(async one => {
      const chat = one.lines.map((said, i) => ({ line: i + 1, at: `2026-12-28 1${i}:05`, said }))
      const got = await ask(
        { channel: one.where, chat },
        { it: { type: 'noul', instructions: `Line 1. ${KINDS.open}` } }
      )
      const p = got?.it?.noul ?? 0
      if (p >= 0.7 === one.want) right++
      else console.log(`  ${one.want ? 'miss ' : 'WRONG'} ${p.toFixed(2)} ${one.lines.join(' / ')}`)
    })
  )
  console.log(`Asked and still open: ${pct(right, ASKED.length)}`)
}

async function replaces() {
  const kept = await embed(KEPT.map(k => k.text))
  const fresh = await embed(NEW.map(n => [...n.before, n.text].join('\n')))
  let right = 0
  await Promise.all(
    NEW.map(async (n, i) => {
      const near = KEPT.map((k, j) => ({ k, score: cosine(fresh[i] ?? [], kept[j] ?? []) }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
      const got = await ask(
        {
          new_decision: n.text,
          said_just_before: n.before,
          earlier_decisions: near.map(({ k }) => k.text),
        },
        {
          which: {
            type: 'choice',
            instructions:
              'Which earlier decision no longer holds because of the new one? It must settle the very same question differently.',
            criteria: {
              none: 'None: the new decision is about another matter, customer or occasion',
              ...Object.fromEntries(near.map(({ k }) => [k.id, k.text])),
            },
          },
        }
      )
      const p = got?.which?.probabilities ?? {}
      const best = Object.entries(p)
        .filter(([k]) => k !== 'none')
        .sort((a, b) => b[1] - a[1])[0]
      const chosen = best && best[1] >= 0.6 ? best[0] : null
      if (chosen === n.want) right++
      else
        console.log(
          `  ${n.want ? 'miss ' : 'WRONG'} ${n.text} → ${chosen} (${best?.[0]} ${best?.[1].toFixed(2)}), wanted ${n.want}`
        )
    })
  )
  console.log(`\nReplaces the right one, or none: ${pct(right, NEW.length)}`)
}

const began = Date.now()
try {
  await (
    {
      answers,
      asked,
      decided,
      facts: funnel,
      funnel,
      lines,
      over,
      settled,
      replaces,
      words,
    } as Record<string, () => Promise<void>>
  )[what ?? '']?.()
} finally {
  await proxy.dispose()
  fs.rmSync(dir, { recursive: true })
}
const ms = spent.ms.sort((a, b) => a - b)
console.log(
  `\n${MODEL}: ${spent.calls} calls, ${spent.failed} failed, ${Math.round(spent.tokens / Math.max(1, spent.calls))} tokens a call, $${(spent.cost / Math.max(1, spent.calls)).toFixed(6)} a call, $${spent.cost.toFixed(4)} in all, median ${ms[ms.length >> 1]} ms, ${Math.round((Date.now() - began) / 1000)} s`
)
process.exit(0)
