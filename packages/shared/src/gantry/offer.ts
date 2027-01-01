/**
 * What a reader may do with a thing of Gantry's, and every word on and around the buttons: the web and a phone draw
 * them, each in its own manner. Only what Gantry says this reader may do is here. Pure.
 */
import type {
  GantryAnswer,
  GantryCost,
  GantryIssue,
  GantryNote,
  GantryQuestion,
  GantryRepository,
  GantryStop,
  GantryTask,
  GantryThing,
  GantryUpgrade,
} from './index'
import { buttonQuestion, costWords } from './words'

/** What is sent: the route, `answer` of `/api/gantry/answer`, and its body but for the link. */
export type GantryAct =
  | { route: 'answer'; body: Omit<GantryAnswer, 'url'> }
  | { route: 'note'; body: Omit<GantryNote, 'url'> }
  | { route: 'upgrade'; body: Omit<GantryUpgrade, 'url'> }
  | { route: 'end' | 'again' | 'work' | 'triage'; body?: undefined }

/** What is asked before something ends, starts or spends. */
export interface GantrySure {
  title: string
  message: string
  confirm: string
  ends?: boolean
}

export type GivenAnswers = { questionId: string; text: string }[]
interface FormWords {
  send: string
  /** Said once it was sent. */
  done: string
}
export type GantryForm =
  | (FormWords & { kind: 'note' | 'changes'; label: string; act: (words: string) => GantryAct })
  | (FormWords & {
      kind: 'answers'
      questions: readonly GantryQuestion[]
      act: (answers: GivenAnswers) => GantryAct
    })

interface Look {
  label: string
  look: 'main' | 'plain' | 'quiet'
}
/** `done`: said once Gantry took it. */
export type GantryPress = Look & { act: GantryAct; done: string; sure?: GantrySure }
export type GantryOpener = Look & { form: GantryForm }
export type GantryButton = GantryPress | GantryOpener

export interface GantryOffer {
  /** A page to go to instead, or first. */
  link?: { label: string; url: string }
  /** Why there is nothing to press. */
  says?: string
  buttons: GantryButton[]
}

export function offerOf(thing: GantryThing): GantryOffer {
  if (thing.kind === 'issue') return { buttons: ofIssue(thing) }
  if (thing.kind === 'repository') return { buttons: ofRepository(thing) }
  return thing.stop ? ofStop(thing.stop, thing.url) : ofTask(thing)
}

/** Those that are there. */
const some = (...buttons: (GantryButton | false | null)[]): GantryButton[] =>
  buttons.filter(button => !!button)

// ------------------------------------------------------------------ Starting

const withCost = (words: string, cost: GantryCost | null) =>
  [words, costWords(cost)].filter(Boolean).join(' ')
const OPENS = 'It works on a branch of its own and opens a pull request for a person to review.'
const FIRST_A_PLAN = 'Gantry first writes down what it will build, and waits for a yes.'

function ofIssue({ work, canTriage, category, cost, number, repository }: GantryIssue) {
  const fix = work === 'fix'
  const label = fix ? 'Fix it' : 'Build it'
  const triage = category ? 'Triage again' : 'Triage it'
  return some(
    work && {
      label,
      look: 'main',
      act: { route: 'work' },
      done: 'Gantry has it. It may look at the code first, and then starts by itself.',
      sure: {
        title: `${fix ? 'Fix' : 'Build'} issue ${number} of ${repository}?`,
        message: withCost(fix ? OPENS : `${FIRST_A_PLAN} ${OPENS}`, cost),
        confirm: label,
      },
    },
    canTriage && {
      label: triage,
      look: 'plain',
      act: { route: 'triage' },
      done: 'Gantry reads it now. It takes a minute or two.',
      sure: {
        title: `Have issue ${number} of ${repository} read${category ? ' again' : ''}?`,
        message:
          'Gantry reads the issue, looks at the code where it has to, and labels it. It takes a minute or two.',
        confirm: triage,
      },
    }
  )
}

function ofRepository({ upgradeTo, cost, repository }: GantryRepository) {
  return some(
    upgradeTo !== null && {
      label: `Upgrade to ${upgradeTo}`,
      look: 'main',
      act: { route: 'upgrade', body: { version: upgradeTo } },
      done: 'The upgrade has started.',
      sure: {
        title: `Upgrade ${repository} to ${upgradeTo}?`,
        message: withCost(`Gantry upgrades it now. ${OPENS}`, cost),
        confirm: 'Upgrade',
      },
    }
  )
}

// -------------------------------------------------------------------- A task

const end = (act: GantryAct): GantryPress => ({
  label: 'End the task',
  look: 'quiet',
  act,
  done: 'Gantry is ending the task.',
  sure: {
    title: 'End this task?',
    message: 'Gantry stops working on it. Its branch is kept, and it can be started again.',
    confirm: 'End the task',
    ends: true,
  },
})

const NOTE: GantryOpener = {
  label: 'Send a note…',
  look: 'plain',
  form: {
    kind: 'note',
    label: 'A note for the agent, which reads it while it works',
    send: 'Send the note',
    done: 'The note is sent.',
    act: text => ({ route: 'note', body: { text } }),
  },
}

function ofTask(task: GantryTask): GantryOffer {
  const { state, title, cost, pullRequestUrl, canNote, canEnd, canStartAgain } = task
  return {
    ...(state === 'done' &&
      pullRequestUrl && { link: { label: 'Review on GitHub', url: pullRequestUrl } }),
    buttons: some(
      canNote && NOTE,
      state === 'ended' &&
        canStartAgain && {
          label: 'Start again',
          look: 'plain',
          act: { route: 'again' },
          done: 'It has started again.',
          sure: {
            title: 'Start this task again?',
            message: withCost(`“${title}” begins anew, as a new task.`, cost),
            confirm: 'Start again',
          },
        },
      canEnd && end({ route: 'end' })
    ),
  }
}

// -------------------------------------------------------- What it waits with

const ANSWERED = 'Answered. Gantry goes on.'

function ofStop(stop: GantryStop, url: string): GantryOffer {
  const { id: stopId, decisions, inGantry, whyNot, questions } = stop
  if (inGantry) return { link: { label: 'Read it in Gantry', url }, buttons: [] }
  if (!decisions.length) return { says: whyNot ?? 'An admin can answer this.', buttons: [] }

  const answer = (answer: GantryAnswer['answer']): GantryAct => ({
    route: 'answer',
    // An end is an answer too, to the stop that was read.
    body: { stopId, answer },
  })
  const say = (answers: GivenAnswers) => answer({ decision: 'answer', answers })
  const may = (decision: GantryStop['decisions'][number]) => decisions.includes(decision)
  const quick = may('answer') ? buttonQuestion(stop) : null
  return {
    buttons: some(
      may('approve') && approve(stop, answer({ decision: 'approve' })),
      may('changes') && {
        label: 'Ask for changes…',
        look: 'plain',
        form: {
          kind: 'changes',
          label: 'What should be different?',
          send: 'Ask for changes',
          done: 'Sent. Gantry goes on with your note.',
          act: note => answer({ decision: 'changes', note }),
        },
      },
      ...(quick?.options ?? []).map((option): GantryPress => {
        const recommended = option === quick?.recommended
        return {
          label: `${option}${recommended ? ' (recommended)' : ''}`,
          look: recommended ? 'main' : 'plain',
          act: say([{ questionId: quick?.id ?? '', text: option }]),
          done: ANSWERED,
        }
      }),
      may('answer') && {
        label: quick ? 'Something else…' : 'Answer…',
        look: quick ? 'plain' : 'main',
        form: {
          kind: 'answers',
          // What its buttons said already is not what they are after.
          questions: quick ? [{ ...quick, options: [] }] : questions,
          send: !quick && questions.length > 1 ? 'Send the answers' : 'Send the answer',
          done: ANSWERED,
          act: say,
        },
      },
      may('end') && end(answer({ decision: 'end' }))
    ),
  }
}

/** One press, but for more money: that is said, and asked again, also where the sum is not known. */
function approve({ moreMoney, spendsMore }: GantryStop, act: GantryAct): GantryPress {
  if (!moreMoney && !spendsMore)
    return { label: 'Approve', look: 'main', act, done: 'Approved. Gantry goes on.' }
  const label = moreMoney ? `Approve ${moreMoney} more` : 'Approve more money'
  return {
    label,
    look: 'main',
    act,
    done: ANSWERED,
    sure: {
      title: `Let this task spend ${moreMoney ? `${moreMoney} ` : ''}more?`,
      message: moreMoney
        ? 'Gantry goes on, and asks again when that is used.'
        : 'It has reached its spending limit. Approving lets it spend more, and how much more could not be read.',
      confirm: label,
    },
  }
}

// ------------------------------------------------------ Answers being given

/** `option` is a suggested answer's place, or `own` for the reader's words. */
export interface Given {
  option?: number | 'own'
  own: string
}
export const NOT_GIVEN: Given = { own: '' }
export const inOwnWords = (own: string): Given => ({ option: own.trim() ? 'own' : undefined, own })

/** One for each question, with an empty text where there is none yet: Gantry takes an answer to each, or none. */
export const answersOf = (
  questions: readonly GantryQuestion[],
  given: Readonly<Record<string, Given>>
): GivenAnswers =>
  questions.map(({ id, options }) => {
    const { option, own } = given[id] ?? NOT_GIVEN
    return {
      questionId: id,
      text: (typeof option === 'number' ? options[option] : own)?.trim() ?? '',
    }
  })

export const NO_WORDS = 'Write something first'
export const NO_ANSWER = 'Choose an answer, or write your own'
