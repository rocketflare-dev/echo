import { api } from '@rocketflare/kit-sdk/ui-kit'
import { messageSchema } from '@rocketflare/shared/messages/index'
import { type Reaction, reactionPeopleResponseSchema } from '@rocketflare/shared/reactions/index'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { patchMessage } from '../messages/cache'
import { channelUrl } from '../messages/hooks/useMessages'
import { messageKeys } from '../query-keys'

/** The reactions with the caller's `emoji` on or off. Already so: the same list. */
export function withReaction(
  reactions: Reaction[],
  emoji: string,
  on: boolean,
  myName: string
): Reaction[] {
  const held = reactions.find(one => one.emoji === emoji)
  if ((held?.mine ?? false) === on) return reactions
  if (!held) return [...reactions, { emoji, count: 1, mine: true, names: [myName] }]
  const count = held.count + (on ? 1 : -1)
  if (count <= 0) return reactions.filter(one => one !== held)
  const names = on
    ? [...held.names, myName].slice(0, 10)
    : held.names.filter(name => name !== myName)
  return reactions.map(one => (one === held ? { emoji, count, mine: on, names } : one))
}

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
