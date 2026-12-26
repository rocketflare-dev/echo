/** Who has asked since owners could read it. Each opens as that person's Ask Echo (`RecordPage`). */
import { SectionPanel, SkeletonRows, timeAgo } from '@rocketflare/kit-sdk/ui-kit'
import { Link } from 'react-router'
import { PersonAvatar } from '../people/PersonAvatar'
import { useRecordPeople } from './useOversight'

export function RecordPeople() {
  const { data, error } = useRecordPeople()
  return (
    <SectionPanel title="Questions so far">
      <p className="pb-3 text-secondary text-sm">
        An answer can quote private channels and direct messages that person is in.
      </p>
      {error ? (
        <p role="alert" className="text-sm">
          {error.message}
        </p>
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
              <Link
                to={`/ask-echo/of/${person.id}`}
                className="flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left hover:bg-[color:var(--surface-hover)] pointer-coarse:min-h-11"
              >
                <PersonAvatar person={{ ...person, name: person.name ?? person.email }} size="sm" />
                <span className="min-w-0 flex-1 truncate font-medium text-sm">
                  {person.name ?? person.email}
                </span>
                <span className="shrink-0 text-muted text-xs">
                  {questions === 1 ? '1 question' : `${questions} questions`}, {timeAgo(lastAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </SectionPanel>
  )
}
