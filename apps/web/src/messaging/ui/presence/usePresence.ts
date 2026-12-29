/** Who is active and what they say they are doing (`@rocketflare/shared/presence`): read once, then kept by its nudges. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { type HeldPresence, heldOf, withPerson } from '@rocketflare/shared/presence/held'
import {
  MESSAGING_PRESENCE_ENTITY,
  type OwnPresence,
  ownPresenceSchema,
  presenceHintSchema,
  presenceSchema,
  type SetStatus,
} from '@rocketflare/shared/presence/index'
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { presenceKeys } from '../query-keys'

export const PRESENCE_URL = '/api/messaging/presence'

export const presenceQuery = {
  queryKey: presenceKeys.list(),
  queryFn: async (): Promise<HeldPresence> => {
    const answer = await api.get(PRESENCE_URL, {
      schema: presenceSchema,
      showErrorToast: false,
    })
    return heldOf(answer)
  },
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  meta: { refetchOnSocketOpen: true },
}

/** `false`: the reader's own, changed in another tab, or not one this page can take in: read it again. */
export function takePresence(
  event: { type: string; payload?: unknown },
  { queryClient }: { queryClient: QueryClient }
): boolean {
  if (event.type !== 'entity.changed') return false
  if ((event.payload as { entity?: unknown } | undefined)?.entity !== MESSAGING_PRESENCE_ENTITY)
    return false
  const person = presenceHintSchema.safeParse(event.payload).data?.person
  // An answer on its way may be from before this, and would write over it.
  if (!person || queryClient.isFetching({ queryKey: presenceKeys.all })) return false
  queryClient.setQueryData<HeldPresence>(
    presenceKeys.list(),
    held => held && withPerson(held, person)
  )
  return true
}

/** For what draws it: `PresenceKeeper` alone asks, so one that failed is not asked for by every row. */
const heldQuery = { ...presenceQuery, enabled: false }

/** One person's. `known`: the server has answered, so someone it did not name is away. */
export function usePersonPresence(userId: string | null | undefined) {
  const { data, isSuccess } = useQuery({
    ...heldQuery,
    select: held => held.people[userId ?? ''],
  })
  return { known: isSuccess, active: Boolean(data?.activeUntil), status: data?.status ?? null }
}

export const useOwnPresence = () =>
  useQuery({ ...heldQuery, select: (held: HeldPresence) => held.mine }).data

function useSave<T>(path: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (body: T) =>
      api.put<OwnPresence>(`${PRESENCE_URL}/${path}`, body, {
        schema: ownPresenceSchema,
        showErrorToast: false,
      }),
    onSuccess: mine => {
      client.setQueryData<HeldPresence>(presenceKeys.list(), held => held && { ...held, mine })
      return client.invalidateQueries({ queryKey: presenceKeys.all })
    },
  })
}
export const useSetStatus = () => useSave<SetStatus>('status')
export const useSetHidden = () => useSave<{ hidden: boolean }>('hidden')
