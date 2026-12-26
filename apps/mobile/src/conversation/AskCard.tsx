/** What Echo wants to do, and the asker's yes or no to it. */
import {
  ErrorText,
  messageOf,
  useColors,
  useMobile,
  useMutation,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import type { EchoAsk } from '@rocketflare/shared/echo-tools/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { Pressable, Text, View } from 'react-native'
import { routes } from '../server/routes'

export function AskCard({ message, ask }: { message: Message; ask: EchoAsk }) {
  const c = useColors()
  const { api } = useMobile()
  const queries = useQueryClient()
  const answer = useMutation({
    mutationFn: (approve: boolean) =>
      api.ask(routes.answerAsk, {
        params: { id: message.channelId, messageId: message.id },
        body: { askId: ask.id, approve },
      }),
    onSettled: () =>
      queries.invalidateQueries({ queryKey: messageKeys.changes(message.channelId) }),
  })
  const button = (label: string, approve: boolean) => (
    <Pressable
      accessibilityRole="button"
      disabled={answer.isPending}
      onPress={() => answer.mutate(approve)}
      style={{
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 16,
        borderRadius: 8,
        opacity: answer.isPending ? 0.5 : 1,
        backgroundColor: approve ? c.brand : 'transparent',
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: '600', color: approve ? '#ffffff' : c.text }}>
        {label}
      </Text>
    </Pressable>
  )
  return (
    <View
      style={{
        marginTop: 6,
        padding: 12,
        gap: 6,
        borderWidth: 1,
        borderColor: c.line,
        borderRadius: 10,
      }}
    >
      <Text style={{ fontSize: 16, fontWeight: '600', color: c.text }}>{ask.question}</Text>
      {ask.details.map(({ name, value }) => (
        <Text key={name} style={{ fontSize: 15, color: c.text }}>
          <Text style={{ color: c.muted }}>{name}: </Text>
          {value}
        </Text>
      ))}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 4 }}>
        {button('Approve', true)}
        {button('Cancel', false)}
      </View>
      {answer.error ? <ErrorText>{messageOf(answer.error)}</ErrorText> : null}
    </View>
  )
}
