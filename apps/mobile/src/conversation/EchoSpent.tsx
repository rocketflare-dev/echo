import { useColors, useQuery, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { Spent } from '@rocketflare/shared/at-echo/index'
import type { Message } from '@rocketflare/shared/messages/index'
import { spentWords } from '@rocketflare/shared/messages/words'
import { echoStepKeys } from '@rocketflare/shared/messaging/query-keys'
import { Text } from 'react-native'

/** What the answer cost, at the right of Echo's name. The person who asked sees it grow while Echo works. */
export function EchoSpent({ message }: { message: Message }) {
  const c = useColors()
  const queries = useQueryClient()
  const queryKey = echoStepKeys.spent(message.id)
  const { data: soFar = null } = useQuery<Spent | null>({
    queryKey,
    queryFn: () => queries.getQueryData<Spent | null>(queryKey) ?? null,
    staleTime: 'static',
  })
  const words = spentWords(message.echo?.spent ?? soFar)
  return words ? (
    <Text style={{ marginLeft: 'auto', fontSize: 13, color: c.muted }}>{words}</Text>
  ) : null
}
