import { CheckIcon } from '@heroicons/react/24/outline'
import { useSteps } from './steps'

/** The last few things Echo did or is doing, the newest at the bottom. Not read aloud as they change. */
export function EchoSteps({ messageId }: { messageId: string }) {
  const steps = useSteps(messageId)
  if (!steps.length) return null
  return (
    <ul aria-label="What Echo is doing" className="pt-1 pl-9 text-muted text-xs">
      {steps.map(({ n, text, done }) => (
        <li key={n} className="echo-step flex min-w-0 items-center gap-2 py-0.5">
          {done ? (
            <CheckIcon aria-hidden="true" className="size-3.5 shrink-0" />
          ) : (
            <span
              aria-hidden="true"
              className="size-3.5 shrink-0 rounded-full border-2 border-primary border-t-transparent motion-safe:animate-spin"
            />
          )}
          <span className={`truncate ${done ? '' : 'font-medium'}`} title={text}>
            {text}
          </span>
          {done && <span className="sr-only">(done)</span>}
        </li>
      ))}
    </ul>
  )
}
