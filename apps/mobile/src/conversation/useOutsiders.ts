/** Whom the last message here mentioned who is not in the channel. */
import { useMobile, useMutation, useQuery, useQueryClient } from '@rocketflare/plugin-mobile/native'
import type { Named } from '@rocketflare/shared/mentions/draft'
import type { QueryCache } from '@rocketflare/shared/messaging/cache'
import { MESSAGING_MESSAGES_ENTITY } from '@rocketflare/shared/messaging/index'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { useCallback } from 'react'
import { membersReader } from '../server/read'
import { routes } from '../server/routes'
import type { Place } from './outbox'

const NOBODY: Named[] = []
const keyOf = ({ channelId, rootId }: Place) =>
  [MESSAGING_MESSAGES_ENTITY, 'outsiders', channelId, rootId ?? 'channel'] as const

export function keepOutsiders(queries: QueryCache, place: Place, people: Named[]) {
  if (people.length) queries.setQueryData<Named[]>(keyOf(place), people)
}

export function useOutsiders({ channelId, rootId }: Place) {
  const queries = useQueryClient()
  const { api } = useMobile()
  const queryKey = keyOf({ channelId, rootId })
  const people = useQuery<Named[]>({
    queryKey,
    queryFn: () => queries.getQueryData<Named[]>(queryKey) ?? NOBODY,
    initialData: NOBODY,
    staleTime: 'static',
  }).data
  const clear = useCallback(
    () => queries.setQueryData<Named[]>(keyOf({ channelId, rootId }), NOBODY),
    [queries, channelId, rootId]
  )
  const add = useMutation({
    mutationFn: async () =>
      membersReader.parse(
        await api.ask(routes.addMembers, {
          params: { id: channelId },
          body: { userIds: people.map(person => person.id) },
        })
      ),
    onSuccess: members => {
      queries.setQueryData(channelKeys.members(channelId), members)
      void queries.invalidateQueries({ queryKey: channelKeys.all })
      clear()
    },
  })
  return { people, clear, add }
}
