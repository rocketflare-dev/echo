/** What is behind each link, read as this reader while it is on the screen. Loaded with the first link to Gantry. */
import { ApiError } from '@rocketflare/kit-sdk/ui-kit'
import type { Card } from '@rocketflare/shared/cards/index'
import {
  GANTRY_READ_ONLY,
  GANTRY_REFUSED,
  GANTRY_UNAVAILABLE,
  type GantryThing,
} from '@rocketflare/shared/gantry/index'
import { underCard } from '@rocketflare/shared/gantry/words'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useConnect } from '../useConnect'
import { type Act, useAct, useThing } from '../useGantry'
import { BUTTON, OpenIn } from './buttons'
import { Said } from './Said'
import { IssueButtons, RepositoryButtons } from './Starts'
import { TaskButtons } from './TaskButtons'
import { useOnScreen } from './useOnScreen'

export default function Things({ urls, card }: { urls: readonly string[]; card?: Card }) {
  return (
    <ul className="pl-9">
      {urls.map(url => (
        <Thing key={url} url={url} card={card} />
      ))}
    </ul>
  )
}

/** What came of a press. `link`: to the task it began. */
interface Outcome {
  words: string
  link?: string | null
  /** The code of what went wrong. */
  problem?: string
}

/** What is told in our words or Gantry's; anything else, such as a lost network, in these. */
const TOLD = [GANTRY_REFUSED, GANTRY_READ_ONLY, GANTRY_UNAVAILABLE]
const problemOf = (error: Error): Outcome => {
  const code = error instanceof ApiError ? error.code : undefined
  return {
    words:
      code && TOLD.includes(code) ? error.message : 'That did not work. Try again in a moment.',
    problem: code ?? 'unknown',
  }
}

/** Does `act`, and says `done` in place. */
export type Press = (act: Act, done: string) => void

function Thing({ url, card }: { url: string; card?: Card }) {
  const place = useRef<HTMLLIElement>(null)
  const onScreen = useOnScreen(place)
  const changes = useMemo(() => JSON.stringify(card), [card])
  const { data: thing, isPending } = useThing(url, { onScreen, changes })
  const { start, busy } = useAct(url)
  const [outcome, setOutcome] = useState<Outcome>()

  const press: Press = (act, done) =>
    start(act, {
      onSuccess: ({ taskUrl }) => setOutcome({ words: done, link: taskUrl }),
      onError: error => setOutcome(problemOf(error)),
    })
  const shows = thing ? (card ? underCard(card, thing) : 'all') : 'nothing'
  // A row of buttons is likely to come: its place is held, so that messages stay where they are.
  const held = isPending && (!card || card.waiting)
  return (
    <li ref={place}>
      {held && (
        <div
          className="skeleton mt-1 h-8 w-64 max-w-full"
          role="status"
          aria-label="Asking Gantry"
        />
      )}
      {thing && shows !== 'nothing' && (
        <div
          className={
            shows === 'all'
              ? 'surface-inset mt-1 max-w-3xl rounded-lg px-3 py-2 text-sm'
              : 'text-sm'
          }
        >
          {shows === 'all' && <Said thing={thing} />}
          {/* What was begun from here is not begun again. */}
          {!outcome?.link && <Buttons thing={thing} busy={busy} press={press} />}
        </div>
      )}
      {outcome && <Result outcome={outcome} />}
    </li>
  )
}

function Buttons({ thing, ...on }: { thing: GantryThing; busy: boolean; press: Press }) {
  if (thing.kind === 'task') return <TaskButtons key={thing.stop?.id} task={thing} {...on} />
  if (thing.kind === 'issue') return <IssueButtons issue={thing} {...on} />
  return <RepositoryButtons repository={thing} {...on} />
}

/** It takes the focus: the button that had it may be gone. */
function Result({ outcome }: { outcome: Outcome }) {
  const { words, link, problem } = outcome
  const line = useRef<HTMLParagraphElement>(null)
  const connect = useConnect()
  // biome-ignore lint/correctness/useExhaustiveDependencies: each outcome anew
  useEffect(() => {
    // Not from somebody who has gone on to write elsewhere.
    if (!document.activeElement || document.activeElement === document.body) line.current?.focus()
  }, [outcome])
  return (
    <p
      ref={line}
      tabIndex={-1}
      role={problem ? 'alert' : 'status'}
      className={`flex flex-wrap items-center gap-x-2 pt-1 text-xs outline-none ${problem ? 'text-error' : 'text-muted'}`}
    >
      {words}
      {link && <OpenIn url={link}>Follow it in Gantry</OpenIn>}
      {problem === GANTRY_READ_ONLY && (
        <button
          type="button"
          className={`${BUTTON} btn-outline`}
          disabled={connect.isPending}
          onClick={() => connect.mutate()}
        >
          Connect again
        </button>
      )}
    </p>
  )
}
