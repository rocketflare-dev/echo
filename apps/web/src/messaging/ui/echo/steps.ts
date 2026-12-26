/** What Echo is doing for this person, as the live connection tells it (`@rocketflare/shared/echo-steps`). */
import { type EchoStep, echoStepsHintSchema, NO_STEPS } from '@rocketflare/shared/echo-steps/index'
import { MESSAGING_ECHO_STEPS_ENTITY } from '@rocketflare/shared/messaging/index'
import { type QueryClient, useQuery, useQueryClient } from '@tanstack/react-query'
import { echoStepKeys } from '../query-keys'

/** They are never fetched, so every such event is taken. */
export function takeSteps(
  event: { type: string; payload?: unknown },
  { queryClient }: { queryClient: QueryClient }
): boolean {
  if (event.type !== 'entity.changed') return false
  if ((event.payload as { entity?: unknown } | undefined)?.entity !== MESSAGING_ECHO_STEPS_ENTITY)
    return false
  const hint = echoStepsHintSchema.safeParse(event.payload).data
  if (hint) queryClient.setQueryData<EchoStep[]>(echoStepKeys.of(hint.messageId), hint.steps)
  return true
}

export function useSteps(messageId: string): EchoStep[] {
  const client = useQueryClient()
  const queryKey = echoStepKeys.of(messageId)
  return (
    useQuery<EchoStep[]>({
      queryKey,
      queryFn: () => client.getQueryData<EchoStep[]>(queryKey) ?? NO_STEPS,
      staleTime: Number.POSITIVE_INFINITY,
    }).data ?? NO_STEPS
  )
}
