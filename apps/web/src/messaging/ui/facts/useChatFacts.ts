/** Facts kept from public channels (`@rocketflare/shared/pause-reading`): the setting, and where one was said. */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  chatFactSourceSchema,
  chatFactsSchema,
  type SetChatFacts,
} from '@rocketflare/shared/pause-reading/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { chatFactsKeys } from '../query-keys'

const BASE = '/api/messaging/chat-facts'

export const useChatFacts = (enabled = true) =>
  useQuery({
    queryKey: chatFactsKeys.setting(),
    queryFn: () => api.get(BASE, { schema: chatFactsSchema }),
    enabled,
    staleTime: 5 * 60_000,
  })

export function useSetChatFacts() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (change: SetChatFacts) => api.put(BASE, change, { schema: chatFactsSchema }),
    onSuccess: saved => client.setQueryData(chatFactsKeys.setting(), saved),
  })
}

/** `null`: it is gone, or not the reader's to see. */
export const useWhereSaid = (factId: string) =>
  useQuery({
    queryKey: chatFactsKeys.source(factId),
    queryFn: async () => {
      try {
        return await api.get(`${BASE}/source/${encodeURIComponent(factId)}`, {
          schema: chatFactSourceSchema,
        })
      } catch (err) {
        if (err instanceof ApiError && [400, 404].includes(err.status)) return null
        throw err
      }
    },
    // The message may have been deleted since.
    gcTime: 0,
  })
