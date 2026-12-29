import {
  ConfirmModal,
  EmptyState,
  PaginationControls,
  SearchInput,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import { type CustomEmoji, emojiToken } from '@rocketflare/shared/custom-emoji/index'
import { useState } from 'react'
import { EmojiImage } from './EmojiImage'
import { pageOf } from './paged'
import { useCustomEmoji, useRemoveEmoji } from './useCustomEmoji'

const PAGE = 50

/** What the workspace has: search, who added each, and Remove for who may. */
export function ManagePart() {
  const list = useCustomEmoji()
  const remove = useRemoveEmoji()
  const [q, setQ] = useState('')
  const [page, setPage] = useState(1)
  const [removing, setRemoving] = useState<CustomEmoji | null>(null)
  if (list.isPending) return <SkeletonRows />
  if (list.isError)
    return (
      <p role="alert" className="text-error">
        {list.error.message}
      </p>
    )
  const wanted = q.trim().toLowerCase().replaceAll(':', '')
  const found = list.data.items.filter(one => one.name.includes(wanted))
  const shown = pageOf(found, page, PAGE)
  if (list.data.items.length === 0)
    return (
      <EmptyState
        message="No emoji of your own yet"
        description={list.data.canAdd ? 'Upload pictures, or bring them from Slack.' : undefined}
      />
    )
  return (
    <div className="space-y-2">
      <SearchInput
        value={q}
        onChange={value => {
          setQ(value)
          setPage(1)
        }}
        debounceMs={0}
        size="sm"
        placeholder="Search by name…"
        aria-label="Search workspace emoji"
      />
      {found.length === 0 ? (
        <p className="text-muted">None by that name.</p>
      ) : (
        <ul aria-label="Workspace emoji" className="divide-y divide-[color:var(--border-subtle)]">
          {shown.items.map(one => (
            <li key={one.id} className="flex items-center gap-3 py-1">
              <span className="text-xl">
                <EmojiImage id={one.id} name={one.name} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-all">{emojiToken(one.name)}</span>
                <span className="block text-muted text-xs">
                  Added by {one.addedBy?.name ?? 'someone who has left'}
                </span>
              </span>
              {one.canRemove && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm pointer-coarse:min-h-11"
                  aria-label={`Remove ${emojiToken(one.name)}`}
                  onClick={() => setRemoving(one)}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <PaginationControls pagination={shown.pagination} onPageChange={setPage} />
      <ConfirmModal
        isOpen={removing !== null}
        title={`Remove ${removing ? emojiToken(removing.name) : ''}?`}
        message="Messages and reactions that use it will show its name instead."
        confirmText="Remove"
        confirmButtonClass="btn-error"
        isLoading={remove.isPending}
        onCancel={() => setRemoving(null)}
        onConfirm={() => {
          if (removing) remove.mutate(removing.id, { onSettled: () => setRemoving(null) })
        }}
      />
    </div>
  )
}
