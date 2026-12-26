/** What Echo wants to do, or what a service asks before it does it, and the asker's answer. */
import {
  ErrorText,
  messageOf,
  useColors,
  useMobile,
  useMutation,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import type { AnswerAsk, EchoAsk } from '@rocketflare/shared/echo-tools/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { messageKeys } from '@rocketflare/shared/messaging/query-keys'
import { Pressable, Text, View } from 'react-native'
import { routes } from '../server/routes'

export function AskCard({ message, ask }: { message: Message; ask: EchoAsk }) {
  const c = useColors()
  const { api } = useMobile()
  const queries = useQueryClient()
  const answer = useMutation({
    mutationFn: (said: Pick<AnswerAsk, 'approve' | 'choice'>) =>
      api.ask(routes.answerAsk, {
        params: { id: message.channelId, messageId: message.id },
        body: { askId: ask.id, ...said },
      }),
    onSettled: () =>
      queries.invalidateQueries({ queryKey: messageKeys.changes(message.channelId) }),
  })
  const button = (label: string, said: Pick<AnswerAsk, 'approve' | 'choice'>, main = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      disabled={answer.isPending}
      onPress={() => answer.mutate(said)}
      style={{
        minHeight: 44,
        justifyContent: 'center',
        paddingHorizontal: 16,
        borderRadius: 8,
        opacity: answer.isPending ? 0.5 : 1,
        borderWidth: said.approve && !main ? 1 : 0,
        borderColor: c.line,
        backgroundColor: main ? c.brand : 'transparent',
      }}
    >
      <Text style={{ fontSize: 15, fontWeight: '600', color: main ? '#ffffff' : c.text }}>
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
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
        {ask.choices
          ? ask.choices.map(({ value, label }, i) =>
              button(label, { approve: true, choice: value }, i === 0)
            )
          : button('Approve', { approve: true }, true)}
        {button(ask.decline ?? 'Cancel', { approve: false })}
      </View>
      {answer.error ? <ErrorText>{messageOf(answer.error)}</ErrorText> : null}
    </View>
  )
}
