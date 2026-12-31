/** The person's channels and direct messages: asked for once, for Home, the DMs and the tabs' numbers. */
import {
  loadSaved,
  useLive,
  useLiveEvents,
  useMobile,
  useQuery,
  useQueryClient,
  useSession,
} from '@rocketflare/plugin-mobile/native'
import { removedFrom } from '@rocketflare/shared/messaging/live'
import { channelKeys } from '@rocketflare/shared/messaging/query-keys'
import { useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { savedName } from '../conversation/feed'
import { channelListReader } from '../server/read'
import { routes } from '../server/routes'
import { dropConversation, type HeldList } from './list'
import { takeEvent } from './live'

export function useChannels() {
  const { api, saved, confirm } = useMobile()
  const list = useQuery({
    queryKey: channelKeys.list(),
    queryFn: (): Promise<HeldList> =>
      loadSaved({
        saved,
        confirm,
        name: 'channels',
        schema: channelListReader,
        ask: async () => channelListReader.parse(await api.ask(routes.channels)),
      }),
  })
  return { ...list, items: list.data?.data.items ?? [], savedAt: list.data?.savedAt ?? null }
}

/** For a screen that shows the list: pulling asks again, and so does opening it with no live connection. */
export function useListRefresh(refetch: () => Promise<unknown>) {
  const live = useLive()
  const [refreshing, setRefreshing] = useState(false)
  useFocusEffect(
    useCallback(() => {
      if (!live) void refetch()
    }, [live, refetch])
  )
  const onRefresh = async () => {
    setRefreshing(true)
    await refetch()
    setRefreshing(false)
  }
  return { refreshing, onRefresh }
}

/**
 * Takes in what comes with a nudge: the unread marks as messages arrive and are read elsewhere, a thread read
 * elsewhere, a new message in the conversation that is open, and who is writing. Being taken out of a conversation
 * drops it, the copy saved on the phone too. Once, for the app.
 */
export function useLiveChannels() {
  const queries = useQueryClient()
  const { user } = useSession()
  const { saved } = useMobile()
  useLiveEvents(event => {
    const removed = removedFrom(event)
    if (!removed) return takeEvent(event, queries, user.id)
    dropConversation(queries, removed)
    void saved?.remove(savedName(removed))
    // The lists are asked for again.
    return false
  })
}
