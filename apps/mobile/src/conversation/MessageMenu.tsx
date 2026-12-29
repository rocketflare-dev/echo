/** What can be done with a message that was held down. Its words can be selected here. */
import { useColors, useMobile } from '@rocketflare/plugin-mobile/native'
import { plainText } from '@rocketflare/shared/messages/format'
import type { Message } from '@rocketflare/shared/messages/index'
import { authorName } from '@rocketflare/shared/messages/words'
import { messageHref } from '@rocketflare/shared/search/index'
import { useState } from 'react'
import { ScrollView, Text } from 'react-native'
import { reportTitle } from '../reports/words'
import { Choice } from './Choice'
import { copy } from './clipboard'
import { EmojiPicker } from './EmojiPicker'
import { QuickEmoji } from './QuickEmoji'
import { useReactor } from './ReactionsProvider'
import { Sheet } from './Sheet'

export function MessageMenu({
  message,
  may,
  onReply,
  onAsk,
  onEdit,
  onDelete,
  onReport,
  block,
  onClose,
}: {
  message: Message
  may: { react: boolean; edit: boolean; delete: boolean }
  /** Absent inside a thread, and for someone who cannot write here. */
  onReply?: (message: Message) => void
  /** Absent where Echo cannot be asked about it. */
  onAsk?: (message: Message) => void
  onEdit: (message: Message) => void
  onDelete: (message: Message) => void
  /** Absent for one's own. */
  onReport?: (message: Message) => void
  /** Of the person who wrote it. Absent for Echo, for someone who left and for oneself. */
  block?: { label: string; onPress: () => void }
  onClose: () => void
}) {
  const c = useColors()
  const reactor = useReactor()
  const { origin } = useMobile().api
  const [picking, setPicking] = useState(false)
  const text = plainText(message.body, message.mentions, true)
  const then = (act: () => void) => () => {
    onClose()
    act()
  }
  if (picking)
    return (
      <Sheet tall onClose={onClose}>
        <EmojiPicker onPick={emoji => then(() => reactor.add(message, emoji))()} />
      </Sheet>
    )
  return (
    <Sheet onClose={onClose}>
      <Text style={{ paddingHorizontal: 20, fontSize: 14, fontWeight: '600', color: c.muted }}>
        {authorName(message)}
      </Text>
      {text ? (
        <ScrollView style={{ flexGrow: 0, maxHeight: 180, marginBottom: 8 }}>
          <Text
            selectable
            style={{ paddingHorizontal: 20, fontSize: 16, lineHeight: 23, color: c.text }}
          >
            {text}
          </Text>
        </ScrollView>
      ) : null}
      {may.react ? (
        <QuickEmoji
          message={message}
          onToggle={emoji => then(() => reactor.toggle(message, emoji))()}
          onMore={() => setPicking(true)}
        />
      ) : null}
      {onReply ? (
        <Choice
          label="Reply in thread"
          icon={{ android: 'reply', ios: 'arrowshape.turn.up.left' }}
          onPress={then(() => onReply(message))}
        />
      ) : null}
      {onAsk ? (
        <Choice
          label="Ask Echo about this"
          icon={{ android: 'smart_toy', ios: 'sparkles' }}
          onPress={then(() => onAsk(message))}
        />
      ) : null}
      {text ? (
        <Choice
          label="Copy text"
          icon={{ android: 'content_copy', ios: 'doc.on.doc' }}
          onPress={then(() => copy(text))}
        />
      ) : null}
      <Choice
        label="Copy link"
        icon={{ android: 'link', ios: 'link' }}
        onPress={then(() => copy(origin + messageHref(message)))}
      />
      {may.edit ? (
        <Choice
          label="Edit"
          icon={{ android: 'edit', ios: 'pencil' }}
          onPress={then(() => onEdit(message))}
        />
      ) : null}
      {onReport ? (
        <Choice
          label={reportTitle(message)}
          icon={{ android: 'flag', ios: 'flag' }}
          onPress={then(() => onReport(message))}
        />
      ) : null}
      {block ? (
        <Choice
          label={block.label}
          icon={{ android: 'block', ios: 'nosign' }}
          onPress={then(block.onPress)}
        />
      ) : null}
      {may.delete ? (
        <Choice
          danger
          label="Delete"
          icon={{ android: 'delete', ios: 'trash' }}
          onPress={then(() => onDelete(message))}
        />
      ) : null}
    </Sheet>
  )
}
