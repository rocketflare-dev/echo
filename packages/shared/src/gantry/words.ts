/** What is said of Gantry's work, the same on the web and on a phone. Pure. */
import type { Card } from '../cards/index'
import {
  GANTRY_READ_ONLY,
  GANTRY_REFUSED,
  GANTRY_UNAVAILABLE,
  type GantryCost,
  type GantryQuestion,
  type GantryStop,
  type GantryThing,
} from './index'

export const dollars = (amount: number) => `$${amount.toFixed(2)}`

/** What some work costs about, as sentences. Empty where Gantry cannot tell. */
export function costWords(cost: GantryCost | null): string {
  if (!cost) return ''
  const { easy, hard, difficulty, asksBefore } = cost
  const one = difficulty ? cost[difficulty] : (easy ?? hard)
  const about =
    !difficulty && easy !== null && hard !== null && easy !== hard
      ? `It costs about ${dollars(easy)} if it is easy, and ${dollars(hard)} if it is hard.`
      : one !== null && `It costs about ${dollars(one)}.`
  const limit =
    asksBefore !== null && `Gantry asks before it spends more than ${dollars(asksBefore)}.`
  return [about, limit].filter(Boolean).join(' ')
}

const OPTIONS_MAX = 4
const OPTION_MAX = 50

/** The one question whose options fit on buttons. */
export function buttonQuestion({ questions }: GantryStop): GantryQuestion | null {
  const [question, ...others] = questions
  if (!question || others.length) return null
  const { options } = question
  const fits = options.length > 0 && options.length <= OPTIONS_MAX
  return fits && options.every(option => option.length <= OPTION_MAX) ? question : null
}

/** An agent's Markdown as plain words: nothing in it is drawn or opened. */
export const plainWords = (markdown: string) =>
  markdown
    .replace(/^```.*$/gm, '')
    .replace(/^#{1,6} +/gm, '')
    .replace(/\*\*(\S(?:.*?\S)?)\*\*/g, '$1')
    .replace(/`/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()

/** Enough of a text to tell it from another. Cards escape, shorten and lay out what they quote. */
const START = 60
const letters = (words: string) => words.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/**
 * Whether a posted card already holds what the task waits with. A task has one address and may ask several times, so a
 * card may be of an earlier question: nobody is to answer one that they were not shown.
 */
export function cardAsks(card: Card, { title, detail, questions }: GantryStop): boolean {
  const shown = letters(`${card.title ?? ''} ${card.text ?? ''}`)
  const asked = questions.length ? questions.map(question => question.text) : [title, detail ?? '']
  return asked.every(words => shown.includes(letters(plainWords(words)).slice(0, START)))
}

/**
 * What belongs under a card Gantry posted: nothing, the buttons alone, or the words of it too (`all`, as under a pasted
 * link). Each question, end and pull request has a card of its own, so an earlier card of the same task says nothing of
 * them.
 */
export function underCard(card: Card, thing: GantryThing): 'nothing' | 'buttons' | 'all' {
  if (thing.kind === 'issue') return 'buttons'
  if (thing.kind === 'repository') return 'all'
  const { state, stateText, stop } = thing
  if (state === 'working') return 'all'
  if (state === 'ended') return card.status?.label === stateText ? 'buttons' : 'nothing'
  if (!stop || !card.waiting) return 'nothing'
  return stop.inGantry || cardAsks(card, stop) ? 'buttons' : 'all'
}

/** Told in our words or Gantry's; anything else that went wrong, such as a lost network, in the same few. */
const TOLD = [GANTRY_REFUSED, GANTRY_READ_ONLY, GANTRY_UNAVAILABLE]
export const problemWords = (code: string | undefined, message: string) =>
  code && TOLD.includes(code) ? message : 'That did not work. Try again in a moment.'
