/** The caller's own conversation with Echo: opening it, clearing it, and knowing it is open. */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import { type Channel, channelSchema } from '@rocketflare/shared/channels/index'
import { MESSAGING_MESSAGES_ENTITY } from '@rocketflare/shared/messaging/index'
import { skipToken, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useMatch } from 'react-router'
import { channelKeys, messageKeys } from '../query-keys'

const BASE = '/api/messaging/direct-messages/echo'

const switchedOff = (error: unknown) =>
  error instanceof ApiError && error.code === 'domain_unavailable'

/** The conversation, made on first use. `data === null`: Ask Echo is off. */
export function useEchoConversation() {
  const client = useQueryClient()
  return useQuery({
    queryKey: channelKeys.echo(),
    queryFn: async (): Promise<Channel | null> => {
      try {
        const channel = await api.post(BASE, undefined, {
          schema: channelSchema,
          showErrorToast: false,
        })
        client.setQueryData(channelKeys.detail(channel.id), channel)
        return channel
      } catch (error) {
        if (switchedOff(error)) return null
        throw error
      }
    },
    // Its id never changes, so a second visit goes straight there. Off is asked about every time.
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnMount: query => (query.state.data ? false : 'always'),
    retry: false,
  })
}

/** Delete everything said there, and forget what this tab holds of it. */
export function useClearEcho(channelId: string, onCleared: () => void) {
  const client = useQueryClient()
  return useMutation({
    // The page says a failure itself.
    mutationFn: () => api.post(`${BASE}/clear`, undefined, { showErrorToast: false }),
    onSuccess: () => {
      client.removeQueries({ queryKey: messageKeys.pages(channelId) })
      client.removeQueries({ queryKey: messageKeys.changes(channelId) })
      client.removeQueries({ queryKey: [MESSAGING_MESSAGES_ENTITY, 'outbox', channelId] })
      onCleared()
      return client.invalidateQueries({ queryKey: channelKeys.detail(channelId) })
    },
    onError: error => {
      if (switchedOff(error)) client.setQueryData(channelKeys.detail(channelId), null)
    },
  })
}

/** The panel's "Ask Echo" path while its conversation is the open one, read from what is held. */
export function useOpenEchoPath(): string | null {
  const id = useMatch('/channels/:channelId')?.params.channelId
  const open = useQuery<Channel | null>({
    queryKey: channelKeys.detail(id ?? ''),
    queryFn: skipToken,
  }).data
  return id && open?.withEcho ? '/ask-echo' : null
}
