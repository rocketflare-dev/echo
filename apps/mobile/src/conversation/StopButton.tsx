/** Ends Echo's work on this person's question. */
import {
  ErrorText,
  messageOf,
  useColors,
  useMobile,
  useMutation,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import type { Message } from '@rocketflare/shared/messages/index'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { Pressable, Text, View } from 'react-native'
import { routes } from '../server/routes'

export function StopButton({ message }: { message: Message }) {
  const c = useColors()
  const { api } = useMobile()
  const queries = useQueryClient()
  const stop = useMutation({
    mutationFn: () =>
      api.ask(routes.stopEcho, { params: { id: message.channelId, messageId: message.id } }),
    onSettled: () =>
      queries.invalidateQueries({ queryKey: messageKeys.changes(message.channelId) }),
  })
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Stop Echo"
        disabled={stop.isPending}
        onPress={() => stop.mutate()}
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
      >
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 12,
            paddingVertical: 5,
            borderWidth: 1,
            borderColor: c.line,
            borderRadius: 8,
          }}
        >
          <View style={{ width: 9, height: 9, borderRadius: 2, backgroundColor: c.text }} />
          <Text style={{ fontSize: 14, fontWeight: '600', color: c.text }}>
            {stop.isPending ? 'Stopping…' : 'Stop'}
          </Text>
        </View>
      </Pressable>
      {stop.error ? <ErrorText>{messageOf(stop.error)}</ErrorText> : null}
    </View>
  )
}
