/**
 * Is a decision for one occasion, and on which day is that over? "We go to the pub on Friday" is; "no meetings on Wednesdays" stands.
 * The model chooses among real days, so it can make none up. Measured by `over` in apps/evals/scripts/chat-signals/run.ts.
 */
import type { Decide } from '../earlier-answers/steps'

/** How far ahead a plan may lie. Later than this it has no last day until a person gives it one. */
const DAYS_AHEAD = 60
/** Less sure than this, it has none: one with no end is found a little too long, and one that ends early is lost. */
const DAY_MIN = 0.3
const DAY_MS = 86_400_000

const inWords = (day: Date) =>
  day.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
const SAID = [', the day it was said', ', the day after']

/** `2027-01-01`, or `null`: it stands until somebody changes it, or the model was not sure. */
export async function lastDayOf(
  decide: Decide,
  { text, before, at }: { text: string; before: readonly string[]; at: Date },
  /** The decision it takes the place of, which may be what names the day. */
  inPlaceOf?: string
): Promise<string | null> {
  const days = Array.from({ length: DAYS_AHEAD }, (_, n): [string, string] => {
    const day = new Date(at.getTime() + n * DAY_MS)
    return [day.toISOString().slice(0, 10), inWords(day) + (SAID[n] ?? '')]
  })
  const answers = await decide({
    state: {
      said_on: inWords(at),
      new_decision: text,
      said_just_before: before,
      ...(inPlaceOf && { in_place_of: inPlaceOf }),
    },
    questions: {
      over: {
        type: 'choice',
        instructions: 'What is the last day on which this decision still matters?',
        criteria: {
          none: 'No last day: a rule, a choice, a price or who is responsible, which stands until somebody changes it, also where it starts on a day or repeats',
          ...Object.fromEntries(days),
        },
      },
    },
  })
  const chances = answers?.over?.probabilities ?? {}
  const [best] = days
    .map(([day]) => ({ day, chance: chances[day] ?? 0 }))
    .sort((a, b) => b.chance - a.chance)
  return best && best.chance >= DAY_MIN && best.chance > (chances.none ?? 0) ? best.day : null
}
