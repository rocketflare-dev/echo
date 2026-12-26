import { useLocalSearchParams, useRoute } from 'expo-router'
import { ConversationScreen } from '../../../../conversation/ConversationScreen'
import { askedFor } from '../../../../conversation/params'

/** One thread, at its reply `?message=`. A link leads here by way of its conversation. */
export default function ThreadRoute() {
  const { id, thread, target } = askedFor(useLocalSearchParams())
  const { params: key } = useRoute()
  return (
    <ConversationScreen
      asked={{ id: thread ? id : null }}
      rootId={thread ?? ''}
      visit={{ key, target }}
    />
  )
}
