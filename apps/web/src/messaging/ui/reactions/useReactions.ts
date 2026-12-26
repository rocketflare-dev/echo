import { api } from '@rocketflare/kit-sdk/ui-kit'
import { messageSchema } from '@rocketflare/shared/messages/index'
import { reactionPeopleResponseSchema } from '@rocketflare/shared/reactions/index'
import { withReaction } from '@rocketflare/shared/reactions/show'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { patchMessage } from '../messages/cache'
import { channelUrl } from '../messages/hooks/useMessages'
import { messageKeys } from '../query-keys'

/** Shown at once, and put back if the server refuses (which the API client says out loud). */
export function useSetReaction(channelId: string, myName: string) {
  const client = useQueryClient()
  return useCallback(
    async (messageId: string, emoji: string, on: boolean) => {
      const set = (value: boolean) =>
        patchMessage(client, channelId, messageId, message => {
          const reactions = withReaction(message.reactions, emoji, value, myName)
          return reactions === message.reactions ? message : { ...message, reactions }
        })
      set(on)
      try {
        const saved = await api.put(
          `${channelUrl(channelId)}/messages/${messageId}/reactions`,
          { emoji, on },
          { schema: messageSchema }
        )
        patchMessage(client, channelId, messageId, held => (saved.rev >= held.rev ? saved : held))
      } catch {
        set(!on)
      }
    },
    [client, channelId, myName]
  )
}

export function useReactionPeople(channelId: string, messageId: string) {
  return useQuery({
    queryKey: [...messageKeys.pages(channelId), 'reactions', messageId],
    queryFn: () =>
      api.get(`${channelUrl(channelId)}/messages/${messageId}/reactions`, {
        schema: reactionPeopleResponseSchema,
      }),
    gcTime: 0,
  })
}
