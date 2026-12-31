/** The message box. Its draft is the conversation's or thread's own, and is kept on the phone. */
import { ErrorText, useColors, useDraft, useMobile } from '@rocketflare/plugin-mobile/native'
import type { About } from '@rocketflare/shared/ask-about/index'
import { ECHO_NAME } from '@rocketflare/shared/at-echo/index'
import type { Channel } from '@rocketflare/shared/channels/index'
import { MESSAGE_FILES_MAX } from '@rocketflare/shared/files/index'
import { ECHO_READS_TEXT } from '@rocketflare/shared/files/refused'
import type { Named } from '@rocketflare/shared/mentions/draft'
import { asksEcho } from '@rocketflare/shared/mentions/index'
import { MESSAGE_BODY_MAX } from '@rocketflare/shared/messages/index'
import { aboutWords } from '@rocketflare/shared/messages/words'
import { withEmoticons } from '@rocketflare/shared/reactions/emoticons'
import { useEffect, useRef, useState } from 'react'
import { Keyboard, Text, View } from 'react-native'
import { useAsksEcho } from '../conversations/useAsksEcho'
import { AttachSheet } from '../files/AttachSheet'
import { Previews } from '../files/Previews'
import type { SendingFile } from '../files/sending'
import { draftName, draftToKeep, EMPTY_DRAFT, keptDraft, labelOf } from './box'
import { MentionBox } from './MentionBox'
import { useChosen } from './OutboxProvider'
import type { Place } from './outbox'
import { RoundTool } from './RoundTool'
import { SmallButton } from './SmallButton'
import { useAsking } from './useAsking'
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
  onSend: (
    body: string,
    mentions: Named[],
    files: SendingFile[],
    about?: About
  ) => Promise<void> | null
}) {
  const { saved } = useMobile()
  const c = useColors()
  const echo = useAsksEcho() && !channel.withEcho
  const state = useBox(EMPTY_DRAFT, echo)
  const { draft, empty, input, put, read, mention } = state
  const place: Place = { channelId: channel.id, rootId }
  const typing = useSayTyping(place, !channel.withEcho)
  const [problem, setProblem] = useState('')
  const chosen = useChosen(place)
  const [attaching, setAttaching] = useState(false)
  const inBox = chosen.items.length + chosen.adding
  const { asking, set: setAsking, get: getAsking } = useAsking(place)
  const about = asking?.about

  const name = draftName(channel.id, rootId)
  const touched = useRef(false)
  const [restored, setRestored] = useState(!saved)
  useDraft(saved, name, draftToKeep({ ...draft, about }), found => {
    const kept = keptDraft(found)
    if (touched.current || !kept.body) return
    put(kept)
    if (kept.about && !getAsking()) setAsking({ about: kept.about, asked: false })
  })
  // What was kept is read in a moment, and would take the place of an `@Echo` put in before it.
  useEffect(() => {
    const timer = setTimeout(() => setRestored(true), 350)
    return () => clearTimeout(timer)
  }, [])

  const ready = restored && asking?.asked === true
  useEffect(() => {
    if (!ready) return
    const now = getAsking()
    if (now) setAsking({ ...now, asked: false })
    input.current?.focus()
    void read().then(({ body }) => {
      if (!asksEcho(body)) mention('echo', ECHO_NAME)
    })
  }, [ready, getAsking, setAsking, input, read, mention])

  const onText = (text: string) => {
    if (text) touched.current = true
    setProblem('')
    if (text.trim()) typing.typed()
    else typing.stopped()
    state.onText(text)
  }
  /** The box is asked for its text, and a second tap must not send it twice. */
  const sending = useRef(false)
  const send = async () => {
    if (sending.current) return
    sending.current = true
    try {
      const { body: typed, mentions } = await read()
      const body = withEmoticons(typed)
      const { items, adding } = chosen.now()
      if (adding > 0 || !(body.trim() || items.length)) return
      if (body.length > MESSAGE_BODY_MAX)
        return setProblem('This message is too long. Shorten it to send.')
      // Only a question to Echo is about anything.
      const about = asksEcho(body) ? getAsking()?.about : undefined
      const kept = onSend(body, mentions, items, about)
      if (!kept)
        return setProblem('Too many messages are waiting. Send or delete some of them first.')
      typing.stopped()
      // Only now, so that an app closed in between has it in one place or the other.
      void kept.then(() => saved?.remove(name))
      state.clear()
      setAsking(null)
      chosen.sent()
    } finally {
      sending.current = false
    }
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
      {about ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 16 }}>
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 14, color: c.muted }}>
            {aboutWords(about)}
          </Text>
          <SmallButton
            quiet
            label="Remove"
            said="Stop asking about this message"
            onPress={() => setAsking(null)}
          />
        </View>
      ) : null}
      <MentionBox
        channel={channel}
        state={state}
        label={labelOf(channel, rootId)}
        echo={echo}
        onText={onText}
        onPictures={found =>
          channel.withEcho ? chosen.say(ECHO_READS_TEXT) : void chosen.add(found)
        }
        tools={
          channel.withEcho ? null : (
            <>
              <RoundTool
                label="Attach files"
                icon={{ android: 'attach_file', ios: 'paperclip' }}
                onPress={() => {
                  Keyboard.dismiss()
                  setAttaching(true)
                }}
              />
              <RoundTool
                label="Mention someone"
                icon={{ android: 'alternate_email', ios: 'at' }}
                onPress={() => {
                  input.current?.focus()
                  input.current?.startMention('@')
                }}
              />
            </>
          )
        }
      >
        <RoundTool
          solid
          label="Send message"
          icon={{ android: 'arrow_upward', ios: 'arrow.up' }}
          disabled={chosen.adding > 0 || (empty && !inBox)}
          onPress={() => void send()}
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
