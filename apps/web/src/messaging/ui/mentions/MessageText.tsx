import { useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import { mentionLabel, type Named } from './draft'

/** A message's text, verbatim, with each mention as a chip; mine and `@channel` stand out. */
export function MessageText({ body, mentions }: { body: string; mentions: readonly Named[] }) {
  const { user } = useAuth()
  return splitMentions(body).map((part, i) => {
    // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
    if (part.kind === 'text') return <span key={i}>{part.text}</span>
    const forMe = part.kind === 'channel' || part.userId === user?.id
    return (
      <span
        // biome-ignore lint/suspicious/noArrayIndexKey: as above
        key={i}
        data-mention={forMe ? 'me' : 'other'}
        className={`mention rounded px-1 ${forMe ? 'font-semibold' : 'font-medium'}`}
      >
        {part.kind === 'channel' ? '@channel' : mentionLabel(mentions, part.userId)}
      </span>
    )
  })
}
