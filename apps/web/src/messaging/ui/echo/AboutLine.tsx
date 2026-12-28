/** The line that says which message a question to Echo is about. */
import type { About } from '@rocketflare/shared/ask-about/index'
import { aboutWords } from '@rocketflare/shared/messages/words'
import { messageHref } from '@rocketflare/shared/search/index'
import { type MouseEvent, useState } from 'react'
import { Link } from 'react-router'
import { BlockedLine } from '../blocking/BlockedLine'
import { useBlocks } from '../blocking/useBlocks'

/** The thread's original is at the top of the list the line is in. */
function showOriginal(event: MouseEvent<HTMLElement>, id: string) {
  const list = event.currentTarget.closest<HTMLElement>('[data-testid="message-scroll"]')
  if (!list) return
  list.scrollTop = 0
  list.querySelector<HTMLElement>(`[data-row="${id}"]`)?.focus({ preventScroll: true })
}

const LINE = 'block max-w-full truncate text-left text-xs'
const OPENS = `${LINE} text-link underline-offset-2 hover:underline pointer-coarse:min-h-11`

/** Above a sent question: it takes the reader to the message asked about. */
export function AboutLink({
  about,
  channelId,
  threadId,
}: {
  about: About
  channelId: string
  threadId: string | null
}) {
  const words = aboutWords(about)
  const blocked = useBlocks().data?.items.some(one => one.id === about.authorId)
  const [shown, setShown] = useState(false)
  if (blocked && !shown && !about.deleted) return <BlockedLine onShow={() => setShown(true)} />
  return (
    <div className="pl-9">
      {about.deleted ? (
        <span className={`${LINE} text-muted`}>{words}</span>
      ) : about.rootId === null ? (
        <button type="button" className={OPENS} onClick={e => showOriginal(e, about.id)}>
          {words}
        </button>
      ) : (
        <Link
          className={`${OPENS} pointer-coarse:content-center`}
          to={messageHref({ channelId, rootId: threadId, seq: about.seq })}
        >
          {words}
        </Link>
      )}
    </div>
  )
}
