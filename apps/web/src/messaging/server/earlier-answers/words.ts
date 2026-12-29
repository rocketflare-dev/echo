/**
 * The answer in a sentence: "No, Ben Frost works at Mosaic." Which line answers, and whether that is a yes or a no, was decided before this (`steps.ts`); the
 * workspace's own model only puts it into words, thinking as little as it can, and its decision model then checks that it says no more than the line does.
 *
 * `null` when there is no model, no budget, no time, or the check says no: the reply then states the line as it was kept or said.
 */
import type { JobCtx } from '@rocketflare/kit-sdk/jobs'
import { EARLIER_ANSWER_PROMPT } from '@rocketflare/shared/answered-before/index'
import { MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { z } from 'zod'
import type { Chosen, Decide, Verdict } from './steps'

const WORDS_MAX = 300
/** Longer than this and the asker is better off with the plain line. */
const WAIT_MS = 6000
export const FAITHFUL_MIN = 0.7

const inTime = <T>(work: Promise<T>): Promise<T> => {
  let timer: ReturnType<typeof setTimeout>
  const late = new Promise<never>((_, refuse) => {
    timer = setTimeout(() => refuse(new Error('too slow')), WAIT_MS)
  })
  return Promise.race([work, late]).finally(() => clearTimeout(timer))
}

export async function answerInWords(
  ctx: Pick<JobCtx, 'ai' | 'logger'> & { tenantId: string },
  decide: Decide,
  { text: question, verdict }: { text: string; verdict: Verdict },
  { thread, line }: Chosen
): Promise<string | null> {
  const source = {
    day: line.day,
    // A line that answers may only make sense after the ones before it.
    lines: thread.lines.slice(0, thread.lines.indexOf(line) + 1).map(one => one.said),
  }
  try {
    const { answer } = await inTime(
      ctx.ai.structured({
        tenantId: ctx.tenantId,
        promptKey: EARLIER_ANSWER_PROMPT,
        feature: `${MESSAGING_ID}:earlier-answer`,
        input: JSON.stringify({ question, verdict, source }),
        schema: z.object({ answer: z.string() }),
        // Not `off`, which some models refuse or take for their most.
        reasoning: 'light',
        temperature: 0,
      })
    )
    const words = answer.split(/\s+/).join(' ').trim()
    // A small model at times ends with a piece of its own tool call.
    if (!words || words.length > WORDS_MAX || words.includes('</')) return null
    const checked = await decide({
      state: { question, source, answer: words },
      questions: {
        faithful: {
          type: 'noul',
          instructions:
            'Does the answer reply to the question, and does the source say everything the answer says?',
          criteria: {
            true: 'The answer is right going by the source alone, a yes or a no included, and adds nothing to it',
            false:
              'The answer adds, changes or guesses something, says yes or no where the source does not show it, mixes up who or what, or does not reply to the question',
          },
        },
      },
    })
    return (checked?.faithful?.noul ?? 0) >= FAITHFUL_MIN ? words : null
  } catch (error) {
    ctx.logger.warn(
      { error: error instanceof Error ? error.name : 'unknown' },
      'messaging: an earlier answer was not put into words'
    )
    return null
  }
}
