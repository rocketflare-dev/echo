/** Block, which asks first, or Unblock: at the foot of a person's profile. */
import { NoSymbolIcon } from '@heroicons/react/24/outline'
import { ConfirmModal } from '@rocketflare/kit-sdk/ui-kit'
import type { Person } from '@rocketflare/shared/channels/index'
import { useState } from 'react'
import { personName } from '../channels/names'
import { useBlockedIds, useSetBlocked } from './useBlocks'

export function BlockButton({ person }: { person: Person }) {
  const { ids, loading } = useBlockedIds()
  const set = useSetBlocked()
  const [asking, setAsking] = useState(false)
  const blocked = ids.has(person.id)
  const name = personName(person)
  if (loading) return null
  return (
    <>
      <button
        type="button"
        className="btn btn-sm gap-1 pointer-coarse:min-h-11"
        disabled={set.isPending}
        onClick={() => (blocked ? set.mutate({ person, on: false }) : setAsking(true))}
      >
        <NoSymbolIcon aria-hidden="true" className="size-4" />
        {blocked ? 'Unblock' : 'Block'}
      </button>
      <ConfirmModal
        isOpen={asking}
        title={`Block ${name}?`}
        message={`You won't get direct messages or notifications from ${name}, and their messages will be covered. They aren't told. In channels, they can still see what you write.`}
        confirmText="Block"
        confirmButtonClass="btn-error"
        isLoading={set.isPending}
        onCancel={() => setAsking(false)}
        onConfirm={() => set.mutate({ person, on: true }, { onSettled: () => setAsking(false) })}
      />
    </>
  )
}
