import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import { splitLinks } from '../messages/links'
import { mentionLabel, type Named } from './draft'

function Linked({ text }: { text: string }) {
  return splitLinks(text).map((part, i) =>
    part.href ? (
      <a
        // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
        key={i}
        href={part.href}
        target="_blank"
        rel="noopener noreferrer"
        className="text-link break-all underline-offset-2 hover:underline"
      >
        {part.text}
      </a>
    ) : (
      part.text
    )
  )
}

/**
 * A message's text, verbatim, with each mention as a chip; mine and `@channel` stand out. `links`
 * makes web addresses open in a new tab: leave it out where the text is already inside a link.
 */
export function MessageText({
  body,
  mentions,
  links = false,
}: {
  body: string
  mentions: readonly Named[]
  links?: boolean
}) {
  const { user } = useAuth()
  return splitMentions(body).map((part, i) => {
    if (part.kind === 'text') {
      const text = links ? <Linked text={part.text} /> : part.text
      // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
      return <span key={i}>{text}</span>
    }
    const forMe = part.kind === 'channel' || (part.kind === 'person' && part.userId === user?.id)
    return (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: as above
        key={i}
        data-mention={forMe ? 'me' : 'other'}
        className={`mention rounded px-1 ${forMe ? 'font-semibold' : 'font-medium'}`}
      >
        {part.kind === 'person'
          ? mentionLabel(mentions, part.userId)
          : `@${part.kind === 'echo' ? ECHO_NAME : part.kind}`}
      </span>
    )
  })
}
