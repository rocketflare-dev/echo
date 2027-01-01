/** What is behind a link, in words. Agents and strangers wrote much of it: shown as plain text, and nothing in it opens. */
import type {
  GantryIssue,
  GantryRepository,
  GantryStop,
  GantryTask,
  GantryThing,
} from '@rocketflare/shared/gantry/index'
import { buttonQuestion, dollars, plainWords } from '@rocketflare/shared/gantry/words'
import { OpenIn } from './buttons'

const TEXT_MAX = 700
const WORDS = 'max-w-[95ch] whitespace-pre-wrap break-words'

const Dot = () => <span aria-hidden="true">·</span>

export function Said({ thing }: { thing: GantryThing }) {
  const facts =
    thing.kind === 'task'
      ? ofTask(thing)
      : thing.kind === 'issue'
        ? ofIssue(thing)
        : ofRepository(thing)
  return (
    <div className="space-y-1">
      <p className="break-words">
        {thing.repository !== thing.title && (
          <span className="text-muted">{thing.repository} </span>
        )}
        <span className="font-semibold">{thing.title}</span>
      </p>
      {facts.length > 0 && (
        <p className="flex flex-wrap gap-x-1.5 text-muted text-xs">
          {facts.map((fact, i) => (
            <span key={fact} className="flex gap-x-1.5">
              {i > 0 && <Dot />}
              {fact}
            </span>
          ))}
        </p>
      )}
      {thing.kind === 'task' && thing.stop && <Asked stop={thing.stop} url={thing.url} />}
      {thing.kind === 'task' && !thing.stop && <Long text={thing.problem} url={thing.url} />}
      {thing.kind === 'issue' && <Long text={thing.reason} url={thing.url} />}
      {thing.kind === 'repository' && <Long text={thing.problem} url={thing.url} />}
      {thing.kind !== 'task' && thing.taskUrl && (
        <OpenIn url={thing.taskUrl}>See the task at work on it</OpenIn>
      )}
    </div>
  )
}

const some = (...facts: (string | null | false | undefined)[]) =>
  facts.filter((fact): fact is string => !!fact)

const ofTask = ({ state, stateText, step, costUsd }: GantryTask) => {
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

function Long({ text, url }: { text: string | null; url: string }) {
  const words = plainWords(text ?? '')
  if (!words) return null
  const cut = words.length > TEXT_MAX
  return (
    <>
      <p className={WORDS}>{cut ? `${words.slice(0, TEXT_MAX).replace(/\s+\S*$/, '')}…` : words}</p>
      {cut && <OpenIn url={url}>Read all of it in Gantry</OpenIn>}
    </>
  )
}

function Asked({ stop, url }: { stop: GantryStop; url: string }) {
  const { title, detail, questions, decisions } = stop
  // Its options are the buttons then.
  const pressed = decisions.includes('answer') ? buttonQuestion(stop) : null
  return (
    <>
      {title && <p className="break-words font-medium">{title}</p>}
      <Long text={detail} url={url} />
      {questions.map(question => (
        <div key={question.id}>
          <p className={WORDS}>{plainWords(question.text)}</p>
          {question !== pressed && question.options.length > 0 && (
            <ul className="list-disc pl-5">
              {question.options.map(option => (
                <li key={option} className="break-words">
                  {option}
                  {option === question.recommended && ' (recommended)'}
                </li>
              ))}
            </ul>
          )}
          {question === pressed && question.reason && (
            <p className={`${WORDS} text-muted text-xs`}>{question.reason}</p>
          )}
        </div>
      ))}
    </>
  )
}
