/** Whom the reader has blocked (`@rocketflare/shared/blocking`): asked once, and again on its nudge. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import { type Blocks, blocksSchema } from '@rocketflare/shared/blocking/index'
import type { Person } from '@rocketflare/shared/channels/index'
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { blockKeys, mentionKeys } from '../query-keys'

const URL = '/api/messaging/blocks'
const NOBODY: ReadonlySet<string> = new Set()

const idsOf = ({ items }: Blocks): ReadonlySet<string> => new Set(items.map(one => one.id))

const blocksQuery = {
  queryKey: blockKeys.list(),
  queryFn: () => api.get(URL, { schema: blocksSchema, showErrorToast: false }),
  staleTime: Number.POSITIVE_INFINITY,
  gcTime: Number.POSITIVE_INFINITY,
  meta: { refetchOnSocketOpen: true },
}

export const useBlocks = () => useQuery(blocksQuery)

/**
 * Their ids. The same Set until the list changes, so what is drawn from it stays as it is.
 * `loading`: not known yet, so no message is to be drawn.
 */
export function useBlockedIds() {
  const { data, isLoading } = useQuery({ ...blocksQuery, select: idsOf })
  return { ids: data ?? NOBODY, loading: isLoading }
}

/**
 * Whom they are, for what is drawn many times over: it never asks, so a list that failed to load is not asked for
 * by every row. `undefined`: not known. `PresenceKeeper` holds the query on every page.
 */
export const useKnownBlockedIds = () =>
  useQuery({ ...blocksQuery, enabled: false, select: idsOf }).data

/** For what takes a live event, outside any component. */
export const isBlocked = (client: QueryClient, userId: string) =>
  client.getQueryData<Blocks>(blockKeys.list())?.items.some(one => one.id === userId) ?? false

export function useSetBlocked() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: ({ person, on }: { person: Person; on: boolean }) =>
      on ? api.put(`${URL}/${person.id}`, undefined) : api.delete(`${URL}/${person.id}`, undefined),
    onSuccess: (_, { person, on }) => {
      client.setQueryData<Blocks>(blockKeys.list(), held => {
        if (!held) return held
        const rest = held.items.filter(one => one.id !== person.id)
        return { items: on ? [...rest, person] : rest }
      })
      void client.invalidateQueries({ queryKey: blockKeys.all })
      void client.invalidateQueries({ queryKey: mentionKeys.all })
    },
  })
}
