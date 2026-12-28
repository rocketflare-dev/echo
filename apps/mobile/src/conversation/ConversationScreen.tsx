/** Which conversation or thread this is, and what to say when it cannot be shown. */
import {
  Button,
  Loading,
  Message,
  openWeb,
  useColors,
  useMobile,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { router } from 'expo-router'
import { useCallback, useEffect, useState } from 'react'
import { Linking, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useBlocks } from '../blocking/useBlocks'
import { useFiles } from '../files/FilesProvider'
import { UPDATE } from '../server/read'
import { Conversation } from './Conversation'
import { type Asked, pageOf } from './params'
import { isNewer, problemOf } from './problem'
import { Stranded } from './Stranded'
import { Title } from './Title'
import { useConversation } from './useConversation'
import type { Visit } from './useLinked'

export function ConversationScreen({
  asked,
  rootId = null,
  visit,
}: {
  asked: Asked
  /** The original, to show its thread. */
  rootId?: string | null
  visit: Visit
}) {
  const c = useColors()
  // On its side, the camera is beside the messages.
  const { left, right } = useSafeAreaInsets()
  const queries = useQueryClient()
  const { id, channel, confirmed, gone, error, retry, setGone, change } = useConversation(asked.id)
  const blocks = useBlocks()
  const { shown } = useFiles()
  const { updateUrl } = useMobile().config
  // Some of the pictures on the phone are from here, and are not theirs to see any more.
  useEffect(() => {
    if (gone) shown.empty()
  }, [gone, shown])
  /** The thread is not there. Whether its conversation still is, is asked. */
  const [lost, setLost] = useState(false)
  const onLost = useCallback(() => {
    setLost(true)
    if (id) void queries.invalidateQueries({ queryKey: channelKeys.detail(id) })
  }, [queries, id])
  return (
    <View style={{ flex: 1, paddingLeft: left, paddingRight: right, backgroundColor: c.surface }}>
      <Title
        channel={gone ? null : channel}
        thread={rootId !== null}
        name={gone ? 'Not found' : ''}
      />
      {gone ? (
        <>
          {/* The same words whether it is not there or not for this person: which, they are not told. */}
          <Message
            title="You cannot open this conversation"
            body="The link may be wrong, or you may not be in it any more."
          >
            <Button label="Browse channels" onPress={() => openWeb('/channels?view=browse')} />
          </Message>
          {id ? <Stranded channelId={id} /> : null}
        </>
      ) : lost && id ? (
        <Message
          title="This thread is not there"
          body="The link may be wrong, or what was said here was cleared."
        >
          <Button
            label="Open the conversation"
            onPress={() => router.dismissTo(`/conversation/${id}`)}
          />
        </Message>
      ) : channel ? (
        <Conversation
          key={channel.id}
          channel={channel}
          rootId={rootId}
          // A private one is not drawn until the server says it is still open to this person, and none
          // until it is known, or cannot be, whose messages to cover.
          hidden={(channel.kind === 'private' && !confirmed) || !blocks.settled}
          visit={visit}
          onGone={rootId ? onLost : setGone}
          change={change}
        />
      ) : isNewer(error) ? (
        <Message title={UPDATE} body={problemOf(error)}>
          {updateUrl ? (
            <Button
              label="Update"
              onPress={() => void Linking.openURL(updateUrl).catch(() => {})}
            />
          ) : null}
          <Button
            quiet={Boolean(updateUrl)}
            label="Open the web page"
            onPress={() => openWeb(id ? pageOf(id, { thread: rootId ?? undefined }) : '/ask-echo')}
          />
        </Message>
      ) : error ? (
        <Message title="The conversation did not load" body={problemOf(error)}>
          <Button label="Try again" onPress={retry} />
        </Message>
      ) : (
        <Loading style={{ backgroundColor: c.surface }} />
      )}
    </View>
  )
}
