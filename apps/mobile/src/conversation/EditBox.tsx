/** In the message box's place while a message is being changed. Give it `key={message.id}`. */
import { ErrorText, messageOf, useColors, useMutation } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { fromWire, toWire } from '@rocketflare/shared/mentions/draft'
import { MESSAGE_BODY_MAX, type Message } from '@rocketflare/shared/messages/index'
import { useEffect, useRef } from 'react'
import { BackHandler, Text, View } from 'react-native'
import { boxOf } from './box'
import { MentionBox } from './MentionBox'
import { RoundTool } from './RoundTool'
import { SmallButton } from './SmallButton'
import { useBox } from './useBox'

export function EditBox({
  channel,
  message,
  onSave,
  onDone,
}: {
  channel: Channel
  message: Message
  onSave: (id: string, body: string) => Promise<unknown>
  onDone: () => void
}) {
  const c = useColors()
  // An edit asks nothing of Echo.
  const state = useBox(() => boxOf(fromWire(message.body, message.mentions)), false)
  const body = toWire(state.box.draft)
  const save = useMutation({
    mutationFn: (body: string) => onSave(message.id, body),
    onSuccess: onDone,
    // A deleted message has nothing left to edit; other failures keep the text to try again.
    onError: error => {
      if ((error as { code?: string }).code === 'message_deleted') onDone()
    },
  })
  const tooLong = body.length > MESSAGE_BODY_MAX

  // The first Back closes the keyboard, the next one this, and only then the conversation.
  const done = useRef(onDone)
  done.current = onDone
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      done.current()
      return true
    })
    return () => sub.remove()
  }, [])

  // The menu this came from is still closing, and Android opens no keyboard under it.
  const { put } = state
  useEffect(() => {
    const timer = setTimeout(() => put(now => now), 300)
    return () => clearTimeout(timer)
  }, [put])

  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 16 }}>
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.text }}>
          Editing your message
        </Text>
        <SmallButton quiet label="Cancel" said="Cancel editing" onPress={onDone} />
      </View>
      {tooLong || save.isError ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
          <ErrorText>
            {tooLong
              ? 'This message is too long. Shorten it to save.'
              : `Not saved. ${messageOf(save.error)}`}
          </ErrorText>
        </View>
      ) : null}
      <MentionBox
        channel={channel}
        state={state}
        label="Edit your message"
        echo={false}
        onText={state.onText}
      >
        <View style={{ flex: 1 }} />
        <RoundTool
          solid
          label="Save"
          icon={{ android: 'check', ios: 'checkmark' }}
          disabled={!body.trim() || tooLong || save.isPending}
          onPress={() => {
            const now = toWire(state.now().draft)
            if (now === message.body) onDone()
            else save.mutate(now)
          }}
        />
      </MentionBox>
    </View>
  )
}
