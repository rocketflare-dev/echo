import { router, useLocalSearchParams, useRoute } from 'expo-router'
import { useEffect } from 'react'
import { ConversationScreen } from '../../conversation/ConversationScreen'
import { openThread } from '../../conversation/open'
import { askedFor } from '../../conversation/params'

/** A channel or direct message, or `echo`: `?message=` and `?thread=` are as on its web page. */
export default function ConversationRoute() {
  const asked = askedFor(useLocalSearchParams())
  const { id, thread, target } = asked
  // A thread opens over its conversation, so that Back leads here. The link is followed once.
  useEffect(() => {
    if (!id || !thread) return
    router.setParams({ thread: undefined, message: undefined })
    openThread(id, thread, target)
  }, [id, thread, target])
  // New each time a link is followed here, the same link again included.
  const { params: key } = useRoute()
  // With a thread, the linked message is one of its replies.
  const visit = { key, target: thread ? undefined : target }
  return <ConversationScreen asked={asked} visit={visit} />
}
