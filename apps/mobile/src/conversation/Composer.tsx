/** The message box. Its draft is the conversation's or thread's own, and is kept on the phone. */
import { ErrorText, useDraft, useMobile } from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { MESSAGE_FILES_MAX } from '@rocketflare/shared/files/index'
import { type Named, toWire } from '@rocketflare/shared/mentions/draft'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { useState } from 'react'
import { Keyboard, View } from 'react-native'
import { useAsksEcho } from '../conversations/useAsksEcho'
import { AttachSheet } from '../files/AttachSheet'
import { Previews } from '../files/Previews'
import type { SendingFile } from '../files/sending'
import {
  boxOf,
  draftName,
  draftToKeep,
  EMPTY_BOX,
  emptied,
  keptDraft,
  labelOf,
  withAt,
} from './box'
import { MentionBox } from './MentionBox'
import { useChosen } from './OutboxProvider'
import type { Place } from './outbox'
import { RoundTool } from './RoundTool'
import { useBox } from './useBox'
import { useSayTyping } from './useTyping'

export function Composer({
  channel,
  rootId,
  onSend,
}: {
  channel: Channel
  rootId: string | null
  /** Resolves once it is on the phone, and may leave the box. `null`: too many wait already. */
  onSend: (body: string, mentions: Named[], files: SendingFile[]) => Promise<void> | null
}) {
  const { saved } = useMobile()
  const echo = useAsksEcho() && !channel.withEcho
  const state = useBox(EMPTY_BOX, echo)
  const { draft } = state.box
  const place: Place = { channelId: channel.id, rootId }
  const typing = useSayTyping(place, !channel.withEcho)
  const [problem, setProblem] = useState('')
  const chosen = useChosen(place)
  const [attaching, setAttaching] = useState(false)
  const inBox = chosen.items.length + chosen.adding

  const name = draftName(channel.id, rootId)
  useDraft(saved, name, draftToKeep(draft), found =>
    state.change(now => (now.draft.text ? now : boxOf(keptDraft(found))))
  )

  const onText = (text: string) => {
    setProblem('')
    if (text.trim()) typing.typed()
    else typing.stopped()
    state.onText(text)
  }
  const send = () => {
    const { draft } = state.now()
    const body = toWire(draft)
    const { items, adding } = chosen.now()
    if (adding > 0 || !(body.trim() || items.length)) return
    if (body.length > MESSAGE_BODY_MAX)
      return setProblem('This message is too long. Shorten it to send.')
    // The names to show until the server's answer: as they were chosen.
    const names = draft.mentions.map(span => ({
      id: span.target,
      name: draft.text.slice(span.start + 1, span.end),
    }))
    const kept = onSend(body, names, items)
    if (!kept)
      return setProblem('Too many messages are waiting. Send or delete some of them first.')
    typing.stopped()
    // Only now, so that an app closed in between has it in one place or the other.
    void kept.then(() => saved?.remove(name))
    state.change(now => emptied(now, Date.now()))
    chosen.sent()
  }
  return (
    <>
      {problem ? (
        <View style={{ paddingHorizontal: 16, paddingBottom: 4 }}>
          <ErrorText>{problem}</ErrorText>
        </View>
      ) : null}
      <Previews
        items={chosen.items}
        adding={chosen.adding}
        refused={chosen.refused}
        onRemove={chosen.remove}
      />
      <MentionBox
        channel={channel}
        state={state}
        label={labelOf(channel, rootId)}
        echo={echo}
        onText={onText}
      >
        {channel.withEcho ? null : (
          <RoundTool
            label="Attach files"
            icon={{ android: 'attach_file', ios: 'paperclip' }}
            onPress={() => {
              Keyboard.dismiss()
              setAttaching(true)
            }}
          />
        )}
        {channel.withEcho ? null : (
          <RoundTool
            label="Mention someone"
            icon={{ android: 'alternate_email', ios: 'at' }}
            onPress={() => state.put(withAt)}
          />
        )}
        <View style={{ flex: 1 }} />
        <RoundTool
          solid
          label="Send message"
          icon={{ android: 'arrow_upward', ios: 'arrow.up' }}
          disabled={chosen.adding > 0 || !(draft.text.trim() || inBox)}
          onPress={send}
        />
      </MentionBox>
      {attaching ? (
        <AttachSheet
          room={MESSAGE_FILES_MAX - inBox}
          onFound={found => void chosen.add(found)}
          onProblem={chosen.say}
          onClose={() => setAttaching(false)}
        />
      ) : null}
    </>
  )
}
