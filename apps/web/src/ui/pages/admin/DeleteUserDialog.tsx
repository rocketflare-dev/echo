/** A platform admin deletes the account of somebody who asked by email: what goes, then their address typed. */
import { ExclamationTriangleIcon } from '@heroicons/react/24/outline'
import { ApiError, api, Modal, SkeletonRows, showToast } from '@rocketflare/kit-sdk/ui-kit'
import {
  type AccountDeletion,
  type AdminDeleteAccount,
  accountDeletionSchema,
} from '@rocketflare/shared/delete-account/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { Link } from 'react-router'

const FORM = 'delete-user'
/** The kit's own family for these pages (`queryKeys.admin.users.all`). */
const ADMIN_USERS = ['admin', 'users'] as const

interface Person {
  id: string
  name: string
  email: string
}

export function DeleteUserDialog({ person, onClose }: { person: Person; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [typed, setTyped] = useState('')
  const [everything, setEverything] = useState(false)
  const plan = useQuery({
    queryKey: [...ADMIN_USERS, 'detail', person.id, 'deletion'],
    queryFn: () =>
      api.get(`/api/admin/users/${person.id}/deletion`, { schema: accountDeletionSchema }),
    // Who else is in a workspace changes.
    staleTime: 0,
    gcTime: 0,
  })
  const remove = useMutation({
    mutationFn: (body: AdminDeleteAccount) =>
      api.delete(`/api/admin/users/${person.id}`, body, { showErrorToast: false }),
    onSuccess: async () => {
      showToast(`${person.name}'s account is being deleted`, 'success')
      onClose()
      await queryClient.invalidateQueries({ queryKey: ADMIN_USERS })
    },
    // A refusal that appeared since this opened is shown by what the server now says.
    onError: error => {
      if (error instanceof ApiError && error.status === 409) void plan.refetch()
    },
  })
  const may = plan.data && !plan.data.refused
  const matches = typed.trim().toLowerCase() === person.email.toLowerCase()
  const ready = may && matches && !remove.isPending

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (ready) remove.mutate({ email: typed.trim(), deleteMessages: everything })
  }

  return (
    <Modal
      open
      onClose={onClose}
      dismissable={!remove.isPending}
      title={`Delete ${person.name}'s account`}
      actions={
        <>
          <button
            type="button"
            className="btn btn-sm pointer-coarse:min-h-11"
            onClick={onClose}
            disabled={remove.isPending}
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
              {remove.isPending ? 'Deleting…' : 'Delete this account'}
            </button>
          )}
        </>
      }
    >
      {plan.isPending && <SkeletonRows rows={4} />}
      {plan.isError && (
        <div role="alert" className="space-y-3">
          <p>We couldn't check what deleting this account would do.</p>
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
              disabled={remove.isPending}
            />
            Also delete their messages and files
          </label>
          <label className="block space-y-1">
            <span className="block">
              Type <strong className="break-all">{person.email}</strong> to confirm
            </span>
            <input
              className="input w-full"
              value={typed}
              onChange={event => setTyped(event.target.value)}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              disabled={remove.isPending}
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
      <p>
        Only for somebody who asked, from the address they sign in with. To keep them out and keep
        their account, use Block.
      </p>
      {alone.length > 0 && (
        <div className="alert alert-error items-start text-sm">
          <ExclamationTriangleIcon className="h-5 w-5 shrink-0" aria-hidden />
          <div>
            <p className="font-semibold">
              These workspaces will be deleted entirely, with every message and file in them,
              because nobody else is in them:
            </p>
            <Names items={alone} />
          </div>
        </div>
      )}
      {leaves.length > 0 && (
        <div>
          <p>They will leave:</p>
          <Names items={leaves} />
        </div>
      )}
      <p>
        Their name, address, photo, settings, connections, devices and conversation with Echo are
        deleted. What they wrote to others stays, with no name, unless you tick the box below.
      </p>
      <p className="font-semibold text-base-content">
        They are signed out at once, and it cannot be undone.
      </p>
    </div>
  )
}

function Refusal({ plan: { refused, handOver } }: { plan: AccountDeletion }) {
  if (refused === 'platform_admin')
    return (
      <p role="status">
        This person is a platform admin. Revoke global admin first, then delete the account.
      </p>
    )
  return (
    <div className="space-y-3">
      <p role="status">
        Other people use these workspaces and this person is the only owner. Each needs another
        owner first:
      </p>
      <Names items={handOver} />
    </div>
  )
}

function Names({ items }: { items: AccountDeletion['leaves'] }) {
  return (
    <ul className="list-disc pl-5">
      {items.map(({ id, name }) => (
        <li key={id}>
          <Link to={`/admin/tenants/${id}`} className="link font-semibold">
            {name}
          </Link>
        </li>
      ))}
    </ul>
  )
}
