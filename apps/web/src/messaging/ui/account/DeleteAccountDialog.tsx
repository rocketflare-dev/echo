/** What deleting the account does, said before it is done; or why it cannot be yet. */
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline'
import { Modal, SkeletonRows } from '@rocketflare/kit-sdk/ui-kit'
import { type AccountDeletion, DELETE_ACCOUNT_WORD } from '@rocketflare/shared/delete-account/index'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'
import { useAccountDeletion } from './useAccountDeletion'

const FORM = 'delete-account'

/** Switches to the workspace, then shows its People page (`../notifications/OpenPage`). */
const peopleOf = (tenantId: string) =>
  `/open/${tenantId}?to=${encodeURIComponent('/settings?tab=people')}`

export function DeleteAccountDialog({ onClose }: { onClose: () => void }) {
  const { plan, remove } = useAccountDeletion()
  const [typed, setTyped] = useState('')
  const [everything, setEverything] = useState(false)
  // Once accepted, the page is on its way out.
  const busy = remove.isPending || remove.isSuccess
  const may = plan.data && !plan.data.refused
  const ready = may && typed.trim() === DELETE_ACCOUNT_WORD && !busy

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) remove.mutate(everything)
  }

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!busy}
      title="Delete your account"
      actions={
        <>
          <button
            type="button"
            className="btn btn-sm pointer-coarse:min-h-11"
            onClick={onClose}
            disabled={busy}
          >
            {may ? 'Cancel' : 'Close'}
          </button>
          {may && (
            <button
              type="submit"
              form={FORM}
              className="btn btn-error btn-sm pointer-coarse:min-h-11"
              disabled={!ready}
            >
              {busy ? 'Deleting…' : 'Delete my account'}
            </button>
          )}
        </>
      }
    >
      {plan.isPending && <SkeletonRows rows={4} />}
      {plan.isError && (
        <div role="alert" className="space-y-3">
          <p>We couldn't check what deleting your account would do.</p>
          <button
            type="button"
            className="btn btn-sm pointer-coarse:min-h-11"
            onClick={() => plan.refetch()}
          >
            Try again
          </button>
        </div>
      )}
      {plan.data?.refused && <Refusal plan={plan.data} />}
      {plan.data && may && (
        <form id={FORM} onSubmit={submit} className="space-y-4">
          <Consequences plan={plan.data} />
          <label className="flex items-center gap-2 pointer-coarse:min-h-11">
            <input
              type="checkbox"
              className="checkbox checkbox-sm"
              checked={everything}
              onChange={event => setEverything(event.target.checked)}
              disabled={busy}
            />
            Also delete my messages and files
          </label>
          <label className="block space-y-1">
            <span className="block">
              Type <strong>{DELETE_ACCOUNT_WORD}</strong> to confirm
            </span>
            <input
              className="input w-full"
              value={typed}
              onChange={event => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              disabled={busy}
            />
          </label>
          {remove.isError && (
            <p role="alert" className="alert alert-error text-sm">
              {remove.error.message}
            </p>
          )}
        </form>
      )}
    </Modal>
  )
}

function Consequences({ plan: { leaves, alone } }: { plan: AccountDeletion }) {
  return (
    <div className="space-y-3">
      {alone.length > 0 && (
        <div className="alert alert-error items-start text-sm">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">
              These workspaces will be deleted entirely, with every message and file in them,
              because you are the only person in them:
            </p>
            <Names items={alone} />
          </div>
        </div>
      )}
      {leaves.length > 0 && (
        <div>
          <p>You will leave:</p>
          <Names items={leaves} />
        </div>
      )}
      <p>
        Your name, address, photo, settings, connections, devices and your own conversation with
        Echo are deleted. What you wrote to others stays, with no name, unless you tick the box
        below.
      </p>
      <p className="font-semibold text-base-content">This happens at once and cannot be undone.</p>
    </div>
  )
}

function Refusal({ plan: { refused, handOver } }: { plan: AccountDeletion }) {
  if (refused === 'platform_admin')
    return (
      <p role="status">
        You are a platform admin. Another platform admin must remove that right first, then you can
        delete your account.
      </p>
    )
  return (
    <div className="space-y-3">
      <p role="status">
        Other people use these workspaces and you are the only owner. Make someone else an owner of
        each first, then delete your account.
      </p>
      <ul className="space-y-2">
        {handOver.map(({ id, name }) => (
          <li key={id}>
            <Link
              to={peopleOf(id)}
              className="link pointer-coarse:inline-block pointer-coarse:py-3"
            >
              Choose another owner in {name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Names({ items }: { items: AccountDeletion['leaves'] }) {
  return (
    <ul className="list-disc pl-5">
      {items.map(({ id, name }) => (
        <li key={id}>
          <strong>{name}</strong>
        </li>
      ))}
    </ul>
  )
}
