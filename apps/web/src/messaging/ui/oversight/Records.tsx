/** What was asked and answered while owners could read it: who has asked, then one person's threads. */
import { ArrowLeftIcon } from '@heroicons/react/24/outline'
import {
  formatDateTime,
  PaginationControls,
  SectionPanel,
  SkeletonRows,
  timeAgo,
} from '@rocketflare/kit-sdk/ui-kit'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { Person } from '@rocketflare/shared/channels/index'
import type { EchoRecordThread } from '@rocketflare/shared/echo-oversight/index'
import { useState } from 'react'
import { PersonAvatar } from '../people/PersonAvatar'
import { useRecord, useRecordPeople } from './useOversight'

const nameOf = (person: Person) => person.name ?? person.email

function Failed({ error }: { error: Error }) {
  return (
    <p role="alert" className="text-sm">
      {error.message}
    </p>
  )
}

export function RecordPeople({ onOpen }: { onOpen: (person: Person) => void }) {
  const { data, error } = useRecordPeople()
  return (
    <SectionPanel title="Questions so far">
      <p className="pb-3 text-secondary text-sm">
        An answer can quote private channels and direct messages that person is in.
      </p>
      {error ? (
        <Failed error={error} />
      ) : !data ? (
        <SkeletonRows rows={2} />
      ) : data.items.length === 0 ? (
        <p className="text-sm">Nobody has asked anything since this was turned on.</p>
      ) : (
        <ul
          aria-label="People who have asked"
          className="divide-y divide-[color:var(--border-subtle)]"
        >
          {data.items.map(({ person, questions, lastAt }) => (
            <li key={person.id}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-[color:var(--surface-hover)] pointer-coarse:min-h-11"
                onClick={() => onOpen(person)}
              >
                <PersonAvatar person={{ ...person, name: nameOf(person) }} size="sm" />
                <span className="min-w-0 flex-1 truncate font-medium text-sm">
                  {nameOf(person)}
                </span>
                <span className="shrink-0 text-muted text-xs">
                  {questions === 1 ? '1 question' : `${questions} questions`}, {timeAgo(lastAt)}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </SectionPanel>
  )
}

function Entry({
  entry: { kind, text, at },
  name,
}: {
  entry: EchoRecordThread['entries'][number]
  name: string
}) {
  return (
    <li className={kind === 'answer' ? 'border-[color:var(--border-default)] border-l-2 pl-3' : ''}>
      <p className="text-muted text-xs">
        <span className="font-semibold text-base-content">
          {kind === 'answer' ? ECHO_NAME : name}
        </span>
        {kind === 'edit' && ' changed the question to'} {formatDateTime(at)}
      </p>
      <p className="whitespace-pre-wrap break-words text-sm">
        {text || <span className="text-muted italic">Files only, which are not kept here</span>}
      </p>
    </li>
  )
}

export function PersonRecord({ person, onBack }: { person: Person; onBack: () => void }) {
  const [page, setPage] = useState(1)
  const { data, error, isFetching } = useRecord(person.id, page)
  const name = nameOf(person)
  return (
    <SectionPanel title={`What ${name} asked`}>
      <button
        type="button"
        className="btn btn-ghost btn-sm mb-3 gap-1 pointer-coarse:min-h-11"
        onClick={onBack}
      >
        <ArrowLeftIcon aria-hidden="true" className="size-4" />
        Everyone
      </button>
      {error ? (
        <Failed error={error} />
      ) : !data ? (
        <SkeletonRows rows={3} />
      ) : data.items.length === 0 ? (
        <p className="text-sm">Nothing is recorded for {name}.</p>
      ) : (
        <>
          <ol
            aria-label={`Threads of ${name}`}
            className="divide-y divide-[color:var(--border-subtle)]"
          >
            {data.items.map(thread => (
              <li key={thread.id} className="py-4 first:pt-0">
                <ol className="space-y-3">
                  {thread.entries.map(entry => (
                    <Entry key={entry.id} entry={entry} name={name} />
                  ))}
                </ol>
              </li>
            ))}
          </ol>
          <PaginationControls
            pagination={data.pagination}
            onPageChange={setPage}
            isLoading={isFetching}
          />
        </>
      )}
    </SectionPanel>
  )
}
