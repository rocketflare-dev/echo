/** The public chats Echo has yet to read: what for, when, and Read now. */
import { SectionPanel } from '@rocketflare/kit-sdk/ui-kit'
import type { ReadNow, BackgroundWork as Work } from '@rocketflare/shared/background-work/index'
import { QUIET_MINUTES, UNREAD_MAX } from '@rocketflare/shared/pause-reading/index'
import { useState } from 'react'
import { Link } from 'react-router'
import { useReadNow } from './resource'
import { PANEL_TABLE } from './table'

const time = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })
/** Asked for this lately and still here: it is being read. Later than this, it can be asked for again. */
const READING_MS = 60_000
/** The hourly look would have found it by now, so its reading failed or the day's budget was spent. */
const OVERDUE_MS = 2 * 60 * 60_000

function when(readAt: Date): string {
  const late = Date.now() - readAt.getTime()
  if (late < 0) return time.format(readAt)
  return late < OVERDUE_MS ? 'Any moment now' : 'Overdue'
}

export function WaitingChats({ waiting }: { waiting: Work['waiting'] }) {
  const read = useReadNow()
  const [askedAt, setAskedAt] = useState<Record<string, number>>({})
  const readNow = (id: string, chat: ReadNow) => {
    setAskedAt(asked => ({ ...asked, [id]: Date.now() }))
    read.mutate(chat, { onError: () => setAskedAt(asked => ({ ...asked, [id]: 0 })) })
  }
  return (
    <SectionPanel
      flush
      title="Waiting to be read for facts"
      description={`Echo looks for facts in a public chat once nobody has written in it for ${QUIET_MINUTES} minutes, or at ${UNREAD_MAX} new messages. Decisions it notices at once, as each message is sent.`}
    >
      {read.isError && (
        <p role="alert" className="px-5 pb-3 text-error text-sm">
          {read.error.message}
        </p>
      )}
      {waiting.length === 0 ? (
        <p className="px-5 pb-5 text-secondary text-sm">
          Nothing is waiting. Every public chat is read.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className={PANEL_TABLE} aria-label="Waiting to be read">
            <thead>
              <tr>
                <th>Chat</th>
                <th className="text-right">New messages</th>
                <th>Reads at</th>
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {waiting.map(one => {
                const reading = Date.now() - (askedAt[one.id] ?? 0) < READING_MS
                return (
                  <tr key={one.id}>
                    <td>
                      <Link
                        to={`/channels/${one.channelId}${one.thread ? `?thread=${one.id}` : ''}`}
                        className="font-medium text-link underline-offset-2 hover:underline"
                      >
                        {one.thread ? `Thread in #${one.channelName}` : `#${one.channelName}`}
                      </Link>
                    </td>
                    <td className="text-right tabular-nums">{one.unread}</td>
                    <td className="whitespace-nowrap tabular-nums">{when(one.readAt)}</td>
                    <td className="text-right">
                      <button
                        type="button"
                        className="btn btn-xs"
                        disabled={reading}
                        aria-label={
                          reading
                            ? undefined
                            : `Read ${one.thread ? 'the thread in ' : ''}#${one.channelName} now`
                        }
                        onClick={() =>
                          readNow(one.id, {
                            channelId: one.channelId,
                            rootId: one.thread ? one.id : null,
                          })
                        }
                      >
                        {reading ? 'Reading…' : 'Read now'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </SectionPanel>
  )
}
