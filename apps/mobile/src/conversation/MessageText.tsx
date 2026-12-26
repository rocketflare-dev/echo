import { openLink, useMobile, useSession } from '@rocketflare/plugin-mobile/native'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import { mentionLabel, type Named } from '@rocketflare/shared/mentions/draft'
import { splitMentions } from '@rocketflare/shared/mentions/index'
import { splitLinks } from '@rocketflare/shared/messages/links'
import { Text } from 'react-native'
import { LINK, MENTION } from '../theme'

/** A message's text, verbatim: addresses open, and a mention is a name. It goes inside a `Text`. */
export function MessageText({
  body,
  mentions,
  onLongPress,
}: {
  body: string
  mentions: readonly Named[]
  /** An address takes every touch on it, so it passes this one on. */
  onLongPress?: () => void
}) {
  const { config } = useMobile()
  const { user } = useSession()
  return splitMentions(body).map((part, i) => {
    if (part.kind === 'text')
      return splitLinks(part.text).map(({ text, href }, j) =>
        href ? (
          <Text
            // biome-ignore lint/suspicious/noArrayIndexKey: the parts of one text have no other identity
            key={`${i}:${j}`}
            accessibilityRole="link"
            style={{ color: LINK, textDecorationLine: 'underline' }}
            onPress={() => openLink(href, config)}
            onLongPress={onLongPress}
          >
            {text}
          </Text>
        ) : (
          text
        )
      )
    const forMe = part.kind === 'channel' || (part.kind === 'person' && part.userId === user.id)
    const label =
      part.kind === 'person'
        ? mentionLabel(mentions, part.userId)
        : `@${part.kind === 'echo' ? ECHO_NAME : part.kind}`
    return (
      <Text
        // biome-ignore lint/suspicious/noArrayIndexKey: as above
        key={i}
        style={{ ...(forMe ? MENTION.me : MENTION.other), fontWeight: '600' }}
      >
        {` ${label} `}
      </Text>
    )
  })
}
