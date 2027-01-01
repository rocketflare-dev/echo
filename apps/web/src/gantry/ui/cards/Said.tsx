/** What is behind a link, in words (`saidOf`): shown as plain text, and nothing in it opens. */
import type { GantryThing } from '@rocketflare/shared/gantry/index'
import { READ_ALL, SEE_TASK, saidOf } from '@rocketflare/shared/gantry/said'
import { OpenIn } from './buttons'

const WORDS = 'max-w-[95ch] whitespace-pre-wrap break-words'

export function Said({ thing }: { thing: GantryThing }) {
  const { repository, title, facts, asks, text, questions, taskUrl } = saidOf(thing)
  return (
    <div className="space-y-1">
      <p className="break-words">
        {repository && <span className="text-muted">{repository} </span>}
        <span className="font-semibold">{title}</span>
      </p>
      {facts.length > 0 && (
        <p className="flex flex-wrap gap-x-1.5 text-muted text-xs">
          {facts.map((fact, i) => (
            <span key={fact} className="flex gap-x-1.5">
              {i > 0 && <span aria-hidden="true">·</span>}
              {fact}
            </span>
          ))}
        </p>
      )}
      {asks && <p className="break-words font-medium">{asks}</p>}
      {text && <p className={WORDS}>{text.words}</p>}
      {text?.cut && <OpenIn url={thing.url}>{READ_ALL}</OpenIn>}
      {questions.map(({ id, text, options, reason }) => (
        <div key={id}>
          <p className={WORDS}>{text}</p>
          {options.length > 0 && (
            <ul className="list-disc pl-5">
              {options.map(option => (
                <li key={option} className="break-words">
                  {option}
                </li>
              ))}
            </ul>
          )}
          {reason && <p className={`${WORDS} text-muted text-xs`}>{reason}</p>}
        </div>
      ))}
      {taskUrl && <OpenIn url={taskUrl}>{SEE_TASK}</OpenIn>}
    </div>
  )
}
