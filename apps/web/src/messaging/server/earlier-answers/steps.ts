/**
 * The three questions to Clef, in the words they were measured with (`funnel` in apps/evals/scripts/chat-signals/run.ts;
 * the numbers are in docs/design/signals-from-chat.md). Change a word or a limit only with that run. `null`: no.
 */
import { dayOf, type EarlierLine, type EarlierThread } from './threads'

const WANTS_MIN = 0.4
const SOME_MIN = 0.5
const SURE_MIN = 0.7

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

/** The line that answers it, if any does. What the asker said themselves is no answer to them, only what others spoke after. */
export async function chooseLine(
  asker: ClefAsker,
  question: { channel: string; text: string; userId: string },
  threads: EarlierThread[]
): Promise<{ thread: EarlierThread; line: EarlierLine } | null> {
  const options = new Map<string, { thread: EarlierThread; line: EarlierLine; words: string }>()
  for (const [t, thread] of threads.entries())
    for (const [l, line] of thread.lines.entries()) {
      if (line.authorId === question.userId) continue
      const before = thread.lines[l - 1]
      const words = `${line.day}. ${before ? `After "${before.said}": ` : ''}${line.said}`
      options.set(`t${t}_l${l}`, { thread, line, words })
    }
  if (!options.size) return null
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
  if (1 - none < SOME_MIN) return null
  const [best] = Object.entries(lines).sort(([, a], [, b]) => b - a)
  return options.get(best?.[0] ?? '') ?? null
}

/** Would that thread settle it, and does it still hold? */
export async function settlesIt(
  asker: ClefAsker,
  text: string,
  { thread, line }: { thread: EarlierThread; line: EarlierLine }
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
    },
  })
  return (answers?.sure?.noul ?? 0) >= SURE_MIN
}
