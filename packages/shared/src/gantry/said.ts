/** What is behind a link, in words, for the web and a phone. Agents and strangers wrote much of it: it is shown as plain text. Pure. */
import type { GantryIssue, GantryRepository, GantryStop, GantryTask, GantryThing } from './index'
import { buttonQuestion, dollars, plainWords } from './words'

const TEXT_MAX = 700

/** `cut`: the rest is in Gantry. */
export interface GantryText {
  words: string
  cut: boolean
}
export interface GantrySaid {
  /** Null: it is the title. */
  repository: string | null
  title: string
  facts: string[]
  /** What it waits with. */
  asks: string | null
  text: GantryText | null
  questions: { id: string; text: string; options: string[]; reason: string | null }[]
  /** The task at work on it. */
  taskUrl: string | null
}

export const READ_ALL = 'Read all of it in Gantry'
export const SEE_TASK = 'See the task at work on it'

export function saidOf(thing: GantryThing): GantrySaid {
  const { repository, title } = thing
  const said = {
    repository: repository === title ? null : repository,
    title,
    asks: null,
    questions: [],
  }
  switch (thing.kind) {
    case 'task': {
      const { stop, problem } = thing
      const asked = stop && {
        asks: stop.title || null,
        text: shorter(stop.detail),
        questions: questionsOf(stop),
      }
      return { ...said, facts: ofTask(thing), text: shorter(problem), taskUrl: null, ...asked }
    }
    case 'issue':
      return {
        ...said,
        facts: ofIssue(thing),
        text: shorter(thing.reason),
        taskUrl: thing.taskUrl,
      }
    default:
      return {
        ...said,
        facts: ofRepository(thing),
        text: shorter(thing.problem),
        taskUrl: thing.taskUrl,
      }
  }
}

function shorter(text: string | null): GantryText | null {
  const words = plainWords(text ?? '')
  if (!words) return null
  const cut = words.length > TEXT_MAX
  return { words: cut ? `${words.slice(0, TEXT_MAX).replace(/\s+\S*$/, '')}…` : words, cut }
}

function questionsOf(stop: GantryStop): GantrySaid['questions'] {
  // Its options are the buttons then.
  const pressed = stop.decisions.includes('answer') ? buttonQuestion(stop) : null
  return stop.questions.map(question => {
    const { id, text, options, recommended, reason } = question
    const isPressed = question === pressed
    return {
      id,
      text: plainWords(text),
      options: isPressed
        ? []
        : options.map(option => `${option}${option === recommended ? ' (recommended)' : ''}`),
      reason: isPressed ? reason : null,
    }
  })
}

const some = (...facts: (string | null | false | undefined)[]) =>
  facts.filter((fact): fact is string => !!fact)

function ofTask({ state, stateText, step, costUsd }: GantryTask) {
  const over = state === 'done' || state === 'ended'
  return some(stateText, step, !!costUsd && `${dollars(costUsd)}${over ? '' : ' so far'}`)
}

/** `needs-human` as it is read. */
const named = (word: string | null) =>
  word && (word.charAt(0).toUpperCase() + word.slice(1)).replaceAll('-', ' ')

const ofIssue = ({ number, open, category, difficulty, security, triaging }: GantryIssue) =>
  some(
    `Issue ${number}`,
    !open && 'Closed',
    security && 'Possible security report',
    triaging ? 'Gantry is reading it' : (named(category) ?? 'Not triaged'),
    named(difficulty)
  )

function ofRepository({ version, newestVersion, behind }: GantryRepository) {
  const newer = behind
    ? `${newestVersion ?? 'A newer one'} is out, ${behind} ${behind === 1 ? 'release' : 'releases'} ahead`
    : behind === 0 && 'Up to date'
  return some(version && `On ${version}`, newer)
}
