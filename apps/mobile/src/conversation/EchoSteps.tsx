import { useColors, useQuery, useQueryClient } from '@rocketflare/plugin-mobile/native'
import { type EchoStep, NO_STEPS } from '@rocketflare/shared/echo-steps/index'
import { echoStepKeys } from '@rocketflare/shared/messaging/query-keys'
import { Text, View } from 'react-native'

const LINE = { fontSize: 13, lineHeight: 20 } as const

/** The last few things Echo did or is doing, as the live connection tells the person who asked. */
export function EchoSteps({ messageId }: { messageId: string }) {
  const c = useColors()
  const queries = useQueryClient()
  const queryKey = echoStepKeys.of(messageId)
  const { data: steps = NO_STEPS } = useQuery<EchoStep[]>({
    queryKey,
    queryFn: () => queries.getQueryData<EchoStep[]>(queryKey) ?? NO_STEPS,
    staleTime: 'static',
  })
  return (
    <View>
      {steps.map(({ n, text, done }) => (
        <View
          key={n}
          accessible
          accessibilityLabel={done ? `${text} (done)` : text}
          style={{ flexDirection: 'row' }}
        >
          <Text style={{ ...LINE, width: 20, color: c.muted }}>{done ? '✓' : '›'}</Text>
          <Text numberOfLines={1} style={{ ...LINE, flex: 1, color: done ? c.muted : c.text }}>
            {text}
          </Text>
        </View>
      ))}
    </View>
  )
}
