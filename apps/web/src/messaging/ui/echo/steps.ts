/** What Echo is doing for this person, as the live connection tells it (`@rocketflare/shared/echo-steps`). */
import type { Spent } from '@rocketflare/shared/at-echo/index'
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
  if (hint) {
    queryClient.setQueryData<EchoStep[]>(echoStepKeys.of(hint.messageId), hint.steps)
    if (hint.spent)
      queryClient.setQueryData<Spent | null>(echoStepKeys.spent(hint.messageId), hint.spent)
  }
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

/** What Echo has spent on this answer so far, as it was last told. */
export function useSpentSoFar(messageId: string): Spent | null {
  const client = useQueryClient()
  const queryKey = echoStepKeys.spent(messageId)
  return (
    useQuery<Spent | null>({
      queryKey,
      queryFn: () => client.getQueryData<Spent | null>(queryKey) ?? null,
      staleTime: Number.POSITIVE_INFINITY,
    }).data ?? null
  )
}
