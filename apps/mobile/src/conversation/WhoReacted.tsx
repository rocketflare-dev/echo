/** Everyone who reacted to one message. */
import { messageOf, useColors, useMobile, useQuery } from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { ActivityIndicator, ScrollView, Text, View } from 'react-native'
import { EmojiGlyph } from '../emoji/OwnPicture'
import { whoReactedReader } from '../server/read'
import { routes } from '../server/routes'
import { Picture } from './Picture'
import { Sheet, SheetTitle } from './Sheet'

export function WhoReacted({
  message: { channelId, id },
  onClose,
}: {
  message: Message
  onClose: () => void
}) {
  const c = useColors()
  const { api } = useMobile()
  const who = useQuery({
    queryKey: [...messageKeys.pages(channelId), 'reactions', id],
    queryFn: async () =>
      whoReactedReader.parse(
        await api.ask(routes.whoReacted, { params: { id: channelId, messageId: id } })
      ).items,
    gcTime: 0,
  })
  const text = { fontSize: 16, color: c.text }
  return (
    <Sheet onClose={onClose}>
      <SheetTitle title="Who reacted" />
      {who.isPending ? (
        <ActivityIndicator accessibilityLabel="Loading" color={c.brand} style={{ height: 96 }} />
      ) : who.isError ? (
        <Text accessibilityLiveRegion="polite" style={{ ...text, padding: 20 }}>
          {messageOf(who.error)}
        </Text>
      ) : (
        <ScrollView style={{ flexGrow: 0, maxHeight: 420 }}>
          {who.data.length === 0 ? (
            <Text style={{ ...text, padding: 20, color: c.muted }}>Nobody now.</Text>
          ) : null}
          {who.data.map(({ emoji, people }) => (
            <View key={emoji} style={{ paddingHorizontal: 20, paddingTop: 12 }}>
              <View
                accessible
                accessibilityRole="header"
                accessibilityLabel={`${emoji}, ${people.length}`}
                style={{ alignItems: 'flex-start' }}
              >
                <EmojiGlyph emoji={emoji} size={22} color={c.text} />
              </View>
              {people.map(person => (
                <View
                  key={person.id}
                  accessible
                  style={{ minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 }}
                >
                  <Picture author={person} size={30} />
                  <Text numberOfLines={1} style={{ ...text, flex: 1 }}>
                    {person.name ?? 'Unnamed'}
                  </Text>
                </View>
              ))}
            </View>
          ))}
        </ScrollView>
      )}
    </Sheet>
  )
}
