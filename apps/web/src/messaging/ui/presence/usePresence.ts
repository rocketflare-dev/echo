/** Who is active and what they say they are doing (`@rocketflare/shared/presence`): read once, then kept by its nudges. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  MESSAGING_PRESENCE_ENTITY,
  type OwnPresence,
  ownPresenceSchema,
  type PersonPresence,
  presenceHintSchema,
  presenceSchema,
  type SetStatus,
  type Status,
} from '@rocketflare/shared/presence/index'
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { presenceKeys } from '../query-keys'

export const PRESENCE_URL = '/api/messaging/presence'

interface Shown {
  /** By this browser's clock. 0: away. */
  activeUntil: number
  status: Status | null
}
export interface HeldPresence {
  mine: OwnPresence
  people: Record<string, Shown>
}

const shownOf = ({ activeFor, status }: PersonPresence): Shown => ({
  activeUntil: activeFor && Date.now() + activeFor,
  status,
})

export const presenceQuery = {
  queryKey: presenceKeys.list(),
  queryFn: async (): Promise<HeldPresence> => {
    const { mine, items } = await api.get(PRESENCE_URL, {
      schema: presenceSchema,
      showErrorToast: false,
    })
    return { mine, people: Object.fromEntries(items.map(one => [one.userId, shownOf(one)])) }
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
    held => held && { ...held, people: { ...held.people, [person.userId]: shownOf(person) } }
  )
  return true
}

/** What is over by `now` is taken out: `null` when nothing is. */
export function withoutEnded(held: HeldPresence, now: number): HeldPresence | null {
  const over = (status: Status | null) => Boolean(status?.until && status.until.getTime() <= now)
  let changed = over(held.mine.status)
  const people = Object.fromEntries(
    Object.entries(held.people).map(([id, one]) => {
      const away = one.activeUntil > 0 && one.activeUntil <= now
      if (!away && !over(one.status)) return [id, one]
      changed = true
      return [
        id,
        { activeUntil: away ? 0 : one.activeUntil, status: over(one.status) ? null : one.status },
      ]
    })
  )
  if (!changed) return null
  return { mine: over(held.mine.status) ? { ...held.mine, status: null } : held.mine, people }
}

/** When the next of it ends. */
export const nextEnd = ({ mine, people }: HeldPresence): number =>
  Math.min(
    mine.status?.until?.getTime() ?? Number.POSITIVE_INFINITY,
    ...Object.values(people).flatMap(one => [
      one.activeUntil || Number.POSITIVE_INFINITY,
      one.status?.until?.getTime() ?? Number.POSITIVE_INFINITY,
    ])
  )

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
