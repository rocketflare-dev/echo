/**
 * The three questions to Clef, in the words they were measured with (`funnel` in apps/evals/scripts/chat-signals/run.ts;
 * the numbers are in docs/design/signals-from-chat.md). Change a word or a limit only with that run.
 */
import type { AnswerSureness } from '@rocketflare/shared/signals-reading/index'
import { dayOf, type EarlierLine, type EarlierThread } from './threads'

const WANTS_MIN = 0.4

/**
 * What each level asks for. `some`: that a line answers it at all. `sure`: that the thread settles it. `no`: that the thread shows the
 * answer is no, which needs no `some`: the choice of a line often takes "works somewhere else" for no answer.
 */
const LEVELS: Record<AnswerSureness, { some: number; sure: number; no: number }> = {
  careful: { some: 0.5, sure: 0.85, no: 0.9 },
  balanced: { some: 0.5, sure: 0.7, no: 0.8 },
  eager: { some: 0.35, sure: 0.5, no: 0.7 },
}
/** Under this no thread is looked at again. */
const SOME_LEAST = 0.2

/** Loaded when used: it reaches the app's list of units, which holds this one. */
const clef = () => import('@rocketflare/kit-ai/decisions/clef-only')
type ClefAsker = Parameters<Awaited<ReturnType<typeof clef>>['askClef']>[0]

/** Does the writer need something a colleague could know? Asked of every message, so of the small model. */
export async function wantsToKnow(asker: ClefAsker, text: string): Promise<boolean> {
  const { askClef, CLEF_FLASH } = await clef()
  const answers = await askClef(
    asker,
    {
      state: { message: text },
      questions: {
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
      },
    },
    CLEF_FLASH
  )
  return (answers?.wants?.noul ?? 0) >= WANTS_MIN
}

/** Looked at again before one is shown. The likeliest line is at times about the other name in the question. */
const TRIED = 3
/** Of the kept facts, however unlikely the choice finds them: it takes a fact that says no for no answer. */
const FACTS_TRIED = 2

export interface Chosen {
  /** How likely it is that any line answers it. */
  some: number
  thread: EarlierThread
  line: EarlierLine
}

/**
 * The lines that may answer it, facts first, then likeliest first and one of a thread. What the asker said themselves counts too: everyone in
 * the channel reads the reply.
 */
export async function chooseLines(
  asker: ClefAsker,
  question: { channel: string; text: string },
  threads: EarlierThread[]
): Promise<Chosen[]> {
  const options = new Map<string, { thread: EarlierThread; line: EarlierLine; words: string }>()
  for (const [t, thread] of threads.entries())
    for (const [l, line] of thread.lines.entries()) {
      const before = thread.lines[l - 1]
      const words = `${line.day}. ${before ? `After "${before.said}": ` : ''}${line.said}`
      options.set(`t${t}_l${l}`, { thread, line, words })
    }
  if (!options.size) return []
  const { askClef } = await clef()
  const answers = await askClef(asker, {
    state: { new_message: { channel: question.channel, text: question.text } },
    questions: {
      line: {
        type: 'choice',
        instructions:
          'Which earlier line gives the answer the new message needs? The subject must be the same: the same customer, country, product or rule. Where two lines disagree, the later day counts.',
        criteria: {
          none: 'No earlier line answers it: they are about something else, only near the subject, only ask, or tell of an event that is over',
          ...Object.fromEntries([...options].map(([id, { words }]) => [id, words])),
        },
      },
    },
  })
  const { none = 1, ...lines } = answers?.line?.probabilities ?? {}
  const some = 1 - none
  const best = new Map<EarlierThread, Chosen>()
  for (const [id, probability] of Object.entries(lines).sort(([, a], [, b]) => b - a)) {
    const one = options.get(id)
    if (one && (probability > 0 || one.line.answer.factId) && !best.has(one.thread))
      best.set(one.thread, { some, ...one })
  }
  const likely = [...best.values()]
  const isFact = ({ line }: Chosen) => !!line.answer.factId
  return [
    ...likely.filter(isFact).slice(0, FACTS_TRIED),
    ...(some < SOME_LEAST ? [] : likely.filter(one => !isFact(one)).slice(0, TRIED)),
  ]
}

/** Would that thread settle it, and does it still hold? A no settles it too: asked whether somebody works at one company, that they work at another. */
export async function settlesIt(
  asker: ClefAsker,
  text: string,
  { some, thread, line }: Chosen,
  sureness: AnswerSureness
): Promise<boolean> {
  const { askClef } = await clef()
  const answers = await askClef(asker, {
    state: {
      new_message: text,
      today: dayOf(new Date()),
      earlier_thread: {
        day: line.day,
        channel: thread.channel,
        lines: thread.lines.map(one => one.said),
      },
    },
    questions: {
      sure: {
        type: 'noul',
        instructions:
          'Would the earlier thread, shown to the person who wrote the new message, settle what they need to know?',
        criteria: {
          true: 'It states the answer, about the very same thing, and it is a rule, a value, a place or a person that still holds',
          false:
            'It is about another customer, product, country, place or detail, leaves the point out, only asks, or tells of a single event that is over',
        },
      },
      denies: {
        type: 'noul',
        instructions:
          'The new message asks whether something is so. Does the earlier thread show that the answer is no?',
        criteria: {
          true: 'It says who, where, when, what or how much for that very same thing, and it is not what the message supposes: somebody works at another company, a date is another day, another person is in charge',
          false:
            'The message does not ask whether something is so, or the thread agrees with it, or the thread is about another person, thing or detail and leaves open whether it is so',
        },
      },
    },
  })
  const least = LEVELS[sureness]
  const { sure, denies } = answers ?? {}
  return (some >= least.some && (sure?.noul ?? 0) >= least.sure) || (denies?.noul ?? 0) >= least.no
}

/** Of those that settle it: a fact before the message it may have been read from, but never over something said on a later day. */
export function bestOf(settled: Chosen[]): Chosen | undefined {
  const [first, ...others] = settled
  return others.reduce(
    (best, one) => (one.line.day > (best?.line.day ?? '') && best?.line.answer.factId ? one : best),
    first
  )
}
