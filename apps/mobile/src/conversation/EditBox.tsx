/** In the message box's place while a message is being changed. Give it `key={message.id}`. */
import { ErrorText, messageOf, useColors, useMutation } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { NOT_IN_AN_EDIT } from '@rocketflare/shared/files/refused'
import { bodyOf, htmlOf } from '@rocketflare/shared/messages/html'
import { MESSAGE_BODY_MAX, type Message } from '@rocketflare/shared/messages/index'
import { withEmoticons } from '@rocketflare/shared/reactions/emoticons'
import { useEffect, useRef, useState } from 'react'
import { BackHandler, Text, View } from 'react-native'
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
  const state = useBox({ body: message.body, mentions: message.mentions }, false)
  const { body } = state.draft
  const save = useMutation({
    mutationFn: (body: string) => onSave(message.id, body),
    onSuccess: onDone,
    // A deleted message has nothing left to edit; other failures keep the text to try again.
    onError: error => {
      if ((error as { code?: string }).code === 'message_deleted') onDone()
    },
  })
  const [noFiles, setNoFiles] = useState(false)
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
  const { input } = state
  useEffect(() => {
    const timer = setTimeout(() => {
      input.current?.focus()
      // It opens with the caret before the first word. Past the end is the end.
      input.current?.setSelection(MESSAGE_BODY_MAX, MESSAGE_BODY_MAX)
    }, 300)
    return () => clearTimeout(timer)
  }, [input])

  return (
    <View style={{ borderTopWidth: 1, borderColor: c.line }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 16 }}>
        <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: c.text }}>
          Editing your message
        </Text>
        <SmallButton quiet label="Cancel" said="Cancel editing" onPress={onDone} />
      </View>
      {tooLong || save.isError || noFiles ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
          <ErrorText>
            {tooLong
              ? 'This message is too long. Shorten it to save.'
              : save.isError
                ? `Not saved. ${messageOf(save.error)}`
                : NOT_IN_AN_EDIT}
          </ErrorText>
        </View>
      ) : null}
      <MentionBox
        channel={channel}
        state={state}
        label="Edit your message"
        echo={false}
        onText={text => {
          setNoFiles(false)
          state.onText(text)
        }}
        onPictures={() => setNoFiles(true)}
      >
        <RoundTool
          solid
          label="Save"
          icon={{ android: 'check', ios: 'checkmark' }}
          disabled={state.empty || tooLong || save.isPending}
          onPress={async () => {
            const { body: typed } = await state.read()
            // As the box writes it, which may be another way to say the same.
            const before = bodyOf(htmlOf(message.body, message.mentions))
            const now = withEmoticons(typed)
            if (typed === message.body || typed === before) onDone()
            else if (now.trim() && now.length <= MESSAGE_BODY_MAX) save.mutate(now)
          }}
        />
      </MentionBox>
    </View>
  )
}
