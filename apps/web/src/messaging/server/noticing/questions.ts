/**
 * What Clef is asked of one stretch of chat. The words are the ones that were measured
 * (`lines`, `asked`, `settled` and `replaces` in apps/evals/scripts/chat-signals/run.ts; the numbers are in docs/design/signals-from-chat.md):
 * change a word or a limit only with that run.
 */

/** Loaded where it is asked: a unit may not import it as its module loads. */
const clef = () => import('@rocketflare/kit-ai/decisions/clef-only')
export type ClefAsker = Parameters<Awaited<ReturnType<typeof clef>>['askClef']>[0]

/** As sure as this, or it is not kept. */
export const YES = 0.7
/** Below this a question that was open no longer is. Lower than `YES`, so one read twice does not come and go. */
export const STILL_OPEN = 0.5
const REPLACES_MIN = 0.6
/** Lines before a decision that say what it is about. */
const BEFORE_MAX = 3

const KINDS = {
  decision:
    'Does this line settle something that others are to follow, such as a date, a rule, a choice between options or who does what from now on? Not news or information somebody passes on, an idea, a joke, a question, a plan for one’s own day, or something decided earlier and changed later in this chat.',
  promise:
    'Does the person speaking say in this line that they themselves will do a task? Not an offer in general, a wish, or agreeing with a thumbs up.',
  open: 'Does this line ask a question about work, or ask somebody to do something for work, that no later line in this chat answers or says is done? Asking something back is not an answer. Not small talk, and not an idea put as a question.',
}
const DONE =
  'The person speaking said in this line that they would do a task. Does a later line in this chat say that it is done?'

/**
 * `answered` and `done` are asked of what an earlier reading found, and settle it. `answered` puts the same question
 * as `open`, and the answer counts the other way.
 */
const QUESTIONS = { ...KINDS, answered: KINDS.open, done: DONE }
export type Asked = keyof typeof QUESTIONS

export interface Line {
  /** Who spoke, and what: `Ann: I will call them`. */
  said: string
  /** To the minute. */
  at: string
  asks: Asked[]
}

/** One call for the whole stretch: how likely each answer is a yes. `null`: no answer came. */
export async function askOfStretch(
  asker: ClefAsker,
  where: string,
  lines: readonly Line[]
): Promise<((line: number, asked: Asked) => number) | null> {
  const { askClef } = await clef()
  const answers = await askClef(asker, {
    state: {
      channel: where,
      chat: lines.map(({ said, at }, i) => ({ line: i + 1, at, said })),
    },
    questions: Object.fromEntries(
      lines.flatMap(({ asks }, i) =>
        asks.map(asked => [
          `${asked}_${i}`,
          { type: 'noul' as const, instructions: `Line ${i + 1}. ${QUESTIONS[asked]}` },
        ])
      )
    ),
  })
  return answers && ((line, asked) => answers[`${asked}_${line}`]?.noul ?? 0)
}

/** Which earlier decision the one said in this line takes the place of. `null`: none, or no answer came. */
export async function whichReplaced(
  asker: ClefAsker,
  lines: readonly Line[],
  line: number,
  earlier: readonly { id: string; text: string }[]
): Promise<string | null> {
  if (!earlier.length) return null
  const { askClef } = await clef()
  const answers = await askClef(asker, {
    state: {
      new_decision: lines[line]?.said,
      said_just_before: lines.slice(Math.max(0, line - BEFORE_MAX), line).map(one => one.said),
      earlier_decisions: earlier.map(one => one.text),
    },
    questions: {
      which: {
        type: 'choice',
        instructions:
          'Which earlier decision no longer holds because of the new one? It must settle the very same question differently.',
        criteria: {
          none: 'None: the new decision is about another matter, customer or occasion',
          ...Object.fromEntries(earlier.map(one => [one.id, one.text])),
        },
      },
    },
  })
  const chances = answers?.which?.probabilities ?? {}
  const best = earlier
    .map(({ id }) => ({ id, chance: chances[id] ?? 0 }))
    .sort((a, b) => b.chance - a.chance)[0]
  return best && best.chance >= REPLACES_MIN ? best.id : null
}
