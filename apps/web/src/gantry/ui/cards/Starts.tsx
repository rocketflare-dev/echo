/** The buttons of an issue and of a repository. Each starts work, so each asks first and says what it costs about. */
import { ConfirmModal } from '@rocketflare/kit-sdk/ui-kit'
import type { GantryCost, GantryIssue, GantryRepository } from '@rocketflare/shared/gantry/index'
import { costWords } from '@rocketflare/shared/gantry/words'
import { useState } from 'react'
import type { Act } from '../useGantry'
import { BUTTON, ROW } from './buttons'
import type { Press } from './Things'

interface Asks {
  title: string
  message: string
  confirm: string
  act: Act
  done: string
  kind?: 'btn-error'
}

/** A button that asks before it does anything. */
export function Sure({
  label,
  look = 'btn-outline',
  busy,
  press,
  ...asks
}: Asks & { label: string; look?: string; busy: boolean; press: Press }) {
  const [asking, setAsking] = useState(false)
  return (
    <>
      <button
        type="button"
        className={`${BUTTON} ${look}`}
        disabled={busy}
        onClick={() => setAsking(true)}
      >
        {label}
      </button>
      <ConfirmModal
        isOpen={asking}
        title={asks.title}
        message={asks.message}
        confirmText={asks.confirm}
        confirmButtonClass={asks.kind}
        onCancel={() => setAsking(false)}
        onConfirm={() => {
          setAsking(false)
          press(asks.act, asks.done)
        }}
      />
    </>
  )
}

const withCost = (words: string, cost: GantryCost | null) =>
  [words, costWords(cost)].filter(Boolean).join(' ')
const OPENS = 'It works on a branch of its own and opens a pull request for a person to review.'

interface On {
  busy: boolean
  press: Press
}

export function IssueButtons({ issue, ...on }: { issue: GantryIssue } & On) {
  const { work, canTriage, category, cost, number, repository } = issue
  if (!work && !canTriage) return null
  const fix = work === 'fix'
  const triage = category ? 'Triage again' : 'Triage it'
  return (
    <div className={ROW}>
      {work && (
        <Sure
          label={fix ? 'Fix it' : 'Build it'}
          look="btn-primary"
          title={`${fix ? 'Fix' : 'Build'} issue ${number} of ${repository}?`}
          message={withCost(
            fix
              ? OPENS
              : `Gantry first writes down what it will build, and waits for a yes. ${OPENS}`,
            cost
          )}
          confirm={fix ? 'Fix it' : 'Build it'}
          act={{ route: 'work' }}
          done="Gantry has it. It may look at the code first, and then starts by itself."
          {...on}
        />
      )}
      {canTriage && (
        <Sure
          label={triage}
          title={`Have issue ${number} of ${repository} read${category ? ' again' : ''}?`}
          message="Gantry reads the issue, looks at the code where it has to, and labels it. It takes a minute or two."
          confirm={triage}
          act={{ route: 'triage' }}
          done="Gantry reads it now. It takes a minute or two."
          {...on}
        />
      )}
    </div>
  )
}

export function RepositoryButtons({ repository, ...on }: { repository: GantryRepository } & On) {
  const { upgradeTo, cost } = repository
  if (!upgradeTo) return null
  return (
    <div className={ROW}>
      <Sure
        label={`Upgrade to ${upgradeTo}`}
        look="btn-primary"
        title={`Upgrade ${repository.repository} to ${upgradeTo}?`}
        message={withCost(`Gantry upgrades it now. ${OPENS}`, cost)}
        confirm="Upgrade"
        act={{ route: 'upgrade', body: { version: upgradeTo } }}
        done="The upgrade has started."
        {...on}
      />
    </div>
  )
}

/** A task that failed or was stopped. */
export function StartAgain({
  title,
  cost,
  ...on
}: { title: string; cost: GantryCost | null } & On) {
  return (
    <Sure
      label="Start again"
      title="Start this task again?"
      message={withCost(`“${title}” begins anew, as a new task.`, cost)}
      confirm="Start again"
      act={{ route: 'again' }}
      done="It has started again."
      {...on}
    />
  )
}
