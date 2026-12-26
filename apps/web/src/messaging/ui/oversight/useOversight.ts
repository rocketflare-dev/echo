/** Owners reading Ask Echo: the setting, who has a record, and one person's. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  echoOversightSchema,
  echoRecordPageSchema,
  echoRecordPeopleSchema,
  type SetEchoOversight,
} from '@rocketflare/shared/echo-oversight/index'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { channelKeys, oversightKeys } from '../query-keys'

const BASE = '/api/messaging/echo-oversight'

export const useOversight = () =>
  useQuery({
    queryKey: oversightKeys.setting(),
    queryFn: () => api.get(BASE, { schema: echoOversightSchema }),
  })

export function useSetOversight() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (change: SetEchoOversight) =>
      api.put(BASE, change, { schema: echoOversightSchema }),
    onSuccess: saved => {
      client.setQueryData(oversightKeys.setting(), saved)
      // Off, nothing that was read may stay in this tab.
      if (!saved.on) client.removeQueries({ queryKey: oversightKeys.people() })
      return client.invalidateQueries({ queryKey: channelKeys.all })
    },
  })
}

export const useRecordPeople = () =>
  useQuery({
    queryKey: oversightKeys.people(),
    queryFn: () => api.get(`${BASE}/people`, { schema: echoRecordPeopleSchema }),
  })

/** The latest threads, then older ones as they are asked for. Nobody is nudged, so it looks again by itself. */
export const useRecord = (userId: string) =>
  useInfiniteQuery({
    queryKey: oversightKeys.person(userId),
    queryFn: ({ pageParam }) =>
      api.get(`${BASE}/people/${encodeURIComponent(userId)}?page=${pageParam}&pageSize=20`, {
        schema: echoRecordPageSchema,
      }),
    initialPageParam: 1,
    getNextPageParam: ({ pagination: { page, totalPages } }) =>
      page < totalPages ? page + 1 : undefined,
    refetchInterval: 15_000,
  })
