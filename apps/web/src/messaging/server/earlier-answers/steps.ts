/**
 * The three questions to the workspace's decision model, in the words they were measured with (`funnel` in apps/evals/scripts/chat-signals/run.ts;
 * the numbers are in docs/design/signals-from-chat.md). Change a word or a limit only with that run. They were
 * measured with Clef: another model's scores may lie elsewhere.
 */
import type { AnswerSureness } from '@rocketflare/shared/signals-reading/index'
import { dayOf, type EarlierLine, type EarlierThread } from './threads'

type DecisionRequest = Parameters<Decide>[0]
/** How the workspace's decision model is asked. Its module is loaded when used (`job.ts`): it reaches the app's list of units, which holds this one. */
const model = () => import('@rocketflare/kit-ai/decisions/workspace')
export type Decide = NonNullable<
  Awaited<ReturnType<Awaited<ReturnType<typeof model>>['workspaceDecider']>>
>

const WANTS_MIN = 0.4

/**
 * What each level asks for. `some`: that a line answers it at all. `sure`: that the thread settles it. `no`: that the thread shows the
 * answer is no, which needs no `some`: the choice of a line often takes "works somewhere else" for no answer.
 */
const LEVELS: Record<AnswerSureness, { some: number; sure: number; no: number }> = {
  careful: { some: 0.5, sure: 0.85, no: 0.8 },
  balanced: { some: 0.5, sure: 0.7, no: 0.6 },
  eager: { some: 0.35, sure: 0.5, no: 0.5 },
}
/** Under this no thread is looked at again. */
const SOME_LEAST = 0.2

/** Does the writer need something a colleague could know? Asked of every message. */
export async function wantsToKnow(decide: Decide, text: string): Promise<boolean> {
  const answers = await decide({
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
  })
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
  decide: Decide,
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
  const answers = await decide({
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

/** What the answer is to a question whether something is so. `neither`: another kind of question. It is what the wording begins with. */
export type Verdict = 'yes' | 'no' | 'neither'
const SAID_MIN = 0.5

/** Would the thread settle it? Shared with the run that measures it. */
export const SETTLES = {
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
} satisfies DecisionRequest['questions']

/**
 * Yes or no, asked on its own: beside another question it is judged less well. One choice and not a question each for yes and no: asked "is she still at
 * Lovable?", those took "works at Tessel" for no answer.
 */
export const VERDICT = {
  verdict: {
    type: 'choice',
    instructions:
      'The new message asks whether something is so. Going by the earlier thread, what is the answer now?',
    criteria: {
      yes: 'Yes: the thread says just what the message supposes, of the same person or thing',
      no: 'No: the thread gives another company, place, person, date or value for the very same thing, so what the message supposes does not hold. Somebody who runs or works at one company does not run or work at another',
      open: 'The thread leaves it open: it is about another person, thing or detail',
      other:
        'The message does not ask whether something is so, but who, what, where, when, how or how much',
    },
  },
} satisfies DecisionRequest['questions']

/** `null` when it does not. Would that thread settle it, and does it still hold? A no settles it too: asked whether somebody works at one company, that they work at another. */
export async function settlesIt(
  decide: Decide,
  text: string,
  { some, thread, line }: Chosen,
  sureness: AnswerSureness
): Promise<Verdict | null> {
  const state = {
    new_message: text,
    today: dayOf(new Date()),
    earlier_thread: {
      day: line.day,
      channel: thread.channel,
      lines: thread.lines.map(one => one.said),
    },
  }
  const [settles, said] = await Promise.all([
    decide({ state, questions: SETTLES }),
    decide({ state, questions: VERDICT }),
  ])
  const least = LEVELS[sureness]
  const sure = settles?.sure?.noul ?? 0
  const { yes = 0, no = 0 } = said?.verdict?.probabilities ?? {}
  if (!((some >= least.some && sure >= least.sure) || no >= least.no)) return null
  if (Math.max(yes, no) < SAID_MIN) return 'neither'
  return no > yes ? 'no' : 'yes'
}

/** Most answers take half a second, and one in ten many. */
const SLOW_MS = 1500
/** The first of two to answer: the second is asked only when the first is slow or fails. */
export async function firstOf<T>(ask: () => Promise<T>, slow = SLOW_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const late = new Promise<'late'>(go => {
    timer = setTimeout(go, slow, 'late')
  })
  const first = ask()
  // It answered, failed, or is late.
  const how = await Promise.race([first.then(answer => ({ answer })), late]).catch(
    () => 'failed' as const
  )
  clearTimeout(timer)
  if (typeof how === 'object') return how.answer
  return how === 'failed' ? ask() : Promise.any([first, ask()])
}

/** Does the source say what the sentence says? Asked of `afterVerdict` alone. */
export const SAYS = {
  says: {
    type: 'choice',
    instructions: 'How does the sentence compare with the source?',
    criteria: {
      same: 'The source says everything the sentence says, in these or other words',
      more: 'It adds something the source does not say, such as that something changed, ended, moved or was so before',
      other:
        'It says something different from the source: another name, place, number or date, or the opposite',
    },
  },
} satisfies DecisionRequest['questions']
export const SAYS_MIN = 0.8

/**
 * What a written answer says after its "No," (one word and a comma, in any language), or `null` where it cannot be right: it opens with the other
 * word, or it is a question. Whether it is yes or no was decided before it was written, and beside the source a "No" only confuses.
 */
export function afterVerdict(words: string, verdict: Verdict): string | null {
  if (words.endsWith('?')) return null
  if (verdict === 'neither') return words
  const [, opening = '', rest = ''] = /^(\p{L}+)[,.:]\s+(.+)$/su.exec(words) ?? []
  const wrong = verdict === 'no' ? 'yes' : 'no'
  if (!rest || opening.toLowerCase() === wrong) return null
  return rest
}

/** Of those that settle it: a fact before the message it may have been read from, but never over something said on a later day. */
export function bestOf(settled: Chosen[]): Chosen | undefined {
  const [first, ...others] = settled
  return others.reduce(
    (best, one) => (one.line.day > (best?.line.day ?? '') && best?.line.answer.factId ? one : best),
    first
  )
}
