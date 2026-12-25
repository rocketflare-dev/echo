import type { Message } from '@rocketflare/shared/messages/index'
import { useTypists } from './typing'

export function typingText(names: (string | null)[]): string {
  const [one, two, ...more] = names.map(name => name ?? 'Someone')
  if (!one) return ''
  if (!two) return `${one} is typing…`
  if (!more.length) return `${one} and ${two} are typing…`
  return `${one}, ${two} and ${more.length} ${more.length === 1 ? 'other' : 'others'} are typing…`
}

/** Its room is always there, so the messages do not move as people start and stop. */
export function TypingLine({
  channelId,
  rootId,
  messages,
}: {
  channelId: string
  rootId: string | null
  messages: Message[]
}) {
  const typists = useTypists(channelId, rootId, messages)
  return (
    <p data-testid="typing" className="h-5 shrink-0 truncate px-4 text-muted text-xs leading-5">
      {typingText(typists.map(one => one.name))}
    </p>
  )
}
