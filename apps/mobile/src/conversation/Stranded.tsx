/** What was written in a conversation that has closed to this person: their own words, to copy or delete. */
import { useColors, useSession } from '@rocketflare/plugin-mobile/native'
import { ScrollView } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useStranded } from './OutboxProvider'
import { UnsentRow } from './UnsentRow'

const REASON = 'This conversation is not open to you.'

export function Stranded({ channelId }: { channelId: string }) {
  const c = useColors()
  const insets = useSafeAreaInsets()
  const { user } = useSession()
  const { unsent, forget } = useStranded(channelId)
  if (unsent.length === 0) return null
  return (
    <ScrollView
      style={{ maxHeight: '50%', borderTopWidth: 1, borderColor: c.line }}
      contentContainerStyle={{ paddingBottom: insets.bottom + 8 }}
    >
      {unsent.map(one => (
        <UnsentRow
          key={one.clientId}
          unsent={{ ...one, failed: true, reason: REASON, cannot: 'never' }}
          author={user}
          grouped={false}
          isMember={false}
          onRetry={() => {}}
          onStop={() => {}}
          onForget={forget}
        />
      ))}
    </ScrollView>
  )
}
