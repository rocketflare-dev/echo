/** The message a question to Echo is about: what is kept of it, and the line that says so. */
import { ABOUT_TEXT_MAX, type About } from '@rocketflare/shared/ask-about/index'
import { plainText } from '@rocketflare/shared/messages/format'
import type { Message } from '@rocketflare/shared/messages/index'
import { authorName } from '@rocketflare/shared/messages/words'
import { messageHref } from '@rocketflare/shared/search/index'
import type { MouseEvent } from 'react'
import { Link } from 'react-router'

/** What the server will say of this message, for the box and a message on its way. */
export const aboutOf = (message: Message): About => ({
  id: message.id,
  rootId: message.rootId,
  seq: message.seq,
  author: authorName(message),
  text: plainText(message.body, message.mentions).slice(0, ABOUT_TEXT_MAX),
  deleted: false,
})

export function aboutWords({ author, text, deleted }: About) {
  if (deleted) return 'Asking about a deleted message'
  return text ? `Asking about ${author}: ${text}` : `Asking about ${author}’s files`
}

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
