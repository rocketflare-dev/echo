/** Owners reading Ask Echo: the setting, who has a record, and one person's. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  echoOversightSchema,
  echoRecordPageSchema,
  echoRecordPeopleSchema,
} from '@rocketflare/shared/echo-oversight/index'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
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
    mutationFn: (on: boolean) => api.put(BASE, { on }, { schema: echoOversightSchema }),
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

export const useRecord = (userId: string, page: number) =>
  useQuery({
    queryKey: oversightKeys.person(userId, page),
    queryFn: () =>
      api.get(`${BASE}/people/${encodeURIComponent(userId)}?page=${page}&pageSize=20`, {
        schema: echoRecordPageSchema,
      }),
    placeholderData: keepPreviousData,
  })
