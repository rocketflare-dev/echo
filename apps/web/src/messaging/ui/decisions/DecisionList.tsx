/** A channel's decisions, newest first, in the third column. */
import { PencilIcon, TrashIcon } from '@heroicons/react/24/outline'
import {
  ConfirmModal,
  EmptyState,
  formatDate,
  PaginationControls,
  SkeletonRows,
} from '@rocketflare/kit-sdk/ui-kit'
import type { Channel } from '@rocketflare/shared/channels/index'
import type { Decision } from '@rocketflare/shared/decisions/index'
import { messageHref } from '@rocketflare/shared/search/index'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { useBlockedIds } from '../blocking/useBlocks'
import { EmojiText } from '../custom-emoji/EmojiImage'
import { ChangeDialog } from './DecisionDialog'
import { dayInWords } from './last-day'
import { useDecisionList, useRemoveDecision } from './useDecisions'

const ACTION = 'btn btn-ghost btn-xs pointer-coarse:min-h-11'
const LINK = 'link text-link pointer-coarse:inline-flex pointer-coarse:min-h-11 items-center'

const hrefOf = ({ channelId, message }: Decision) =>
  messageHref({ channelId, rootId: message.rootId, seq: message.seq })

export function DecisionList({
  channel,
  only,
  onShowAll,
}: {
  channel: Channel
  /** One decision, by id: where a message's mark leads. */
  only?: string
  onShowAll: () => void
}) {
  const mayChange = channel.isMember
  const [page, setPage] = useState(1)
  const [past, setPast] = useState(false)
  const list = useDecisionList(channel.id, page, undefined, past, only)
  const blocked = useBlockedIds()
  const remove = useRemoveDecision(channel.id)
  const [editing, setEditing] = useState<Decision | null>(null)
  const [removing, setRemoving] = useState<Decision | null>(null)

  const pages = list.data?.pagination.totalPages
  useEffect(() => {
    if (pages && page > pages) setPage(pages)
  }, [pages, page])

  // Nothing of a blocked person is shown.
  const items = list.data?.items.filter(one => !blocked.ids.has(one.message.author?.id ?? '')) ?? []

  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-3 text-sm">
      {only && (
        <button type="button" className={`${ACTION} -ml-2`} onClick={() => onShowAll()}>
          All decisions
        </button>
      )}
      {list.isPending || blocked.loading ? (
        <SkeletonRows rows={4} />
      ) : !list.data ? (
        <div role="alert" className="space-y-2">
          <p>The decisions did not load.</p>
          <button type="button" className="btn btn-sm" onClick={() => list.refetch()}>
            Try again
          </button>
        </div>
      ) : list.data.items.length === 0 ? (
        <EmptyState
          message={
            only ? 'No longer a decision' : past ? 'No decisions yet' : 'No current decisions'
          }
          description={
            only
              ? 'Someone removed it, or its message was deleted.'
              : mayChange
                ? 'To keep one, choose “Record as a decision” on the message that settled it.'
                : 'Decisions recorded in this channel appear here.'
          }
        />
      ) : (
        <>
          <ul aria-label="Decisions" className="divide-y divide-[color:var(--border-subtle)]">
            {items.map(one => {
              const words = one.words ?? one.message.text
              const later = items.find(other => other.replaces?.id === one.id)
              return (
                <li key={one.id} className="space-y-1 py-2">
                  <p className="whitespace-pre-wrap break-words">
                    {one.replaced ? (
                      <s className="text-muted">
                        <EmojiText text={words} />
                      </s>
                    ) : (
                      <span className={one.over ? 'text-muted' : undefined}>
                        <EmojiText text={words} />
                      </span>
                    )}
                  </p>
                  <p className="text-muted text-xs">
                    <time dateTime={one.message.sentAt.toISOString()}>
                      {formatDate(one.message.sentAt)}
                    </time>
                    {`, said by ${one.message.author?.name ?? 'someone who has left'}`}
                    {one.recordedBy &&
                      `, recorded by ${one.recordedBy.name ?? one.recordedBy.email}`}
                  </p>
                  {one.replaces && (
                    <p className="text-muted text-xs">
                      Takes the place of: <EmojiText text={one.replaces.text} />
                    </p>
                  )}
                  {one.lastDay && !one.replaced && (
                    <p className="text-xs">
                      {one.over ? 'Over. It held until' : 'Holds until'} {dayInWords(one.lastDay)}.
                    </p>
                  )}
                  {one.replaced && (
                    <p className="text-xs">
                      Replaced by a later decision.{' '}
                      {later && (
                        <Link className={LINK} to={hrefOf(later)}>
                          See the later one
                        </Link>
                      )}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-1">
                    <Link className={`${LINK} mr-auto text-xs`} to={hrefOf(one)}>
                      See the message
                    </Link>
                    {mayChange && (
                      <>
                        <button
                          type="button"
                          className={ACTION}
                          aria-label={`Edit decision: ${words}`}
                          onClick={() => setEditing(one)}
                        >
                          <PencilIcon aria-hidden="true" className="size-4" />
                          Edit
                        </button>
                        <button
                          type="button"
                          className={ACTION}
                          aria-label={`Remove decision: ${words}`}
                          onClick={() => setRemoving(one)}
                        >
                          <TrashIcon aria-hidden="true" className="size-4" />
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
          <PaginationControls pagination={list.data.pagination} onPageChange={setPage} />
        </>
      )}
      {!only && (
        <label className="flex cursor-pointer items-center gap-2 pt-3 pointer-coarse:min-h-11">
          <input
            type="checkbox"
            className="checkbox checkbox-sm"
            checked={past}
            onChange={e => {
              setPast(e.target.checked)
              setPage(1)
            }}
          />
          Show replaced and past decisions
        </label>
      )}
      {editing && <ChangeDialog decision={editing} onClose={() => setEditing(null)} />}
      <ConfirmModal
        isOpen={removing !== null}
        title="Remove this decision?"
        message="It comes off the list for everyone. The message stays."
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
