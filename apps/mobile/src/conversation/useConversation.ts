/** Which conversation this is, and whether the person may open it. */
import {
  type Loaded,
  loadSaved,
  useMobile,
  useQuery,
  useQueryClient,
} from '@rocketflare/plugin-mobile/native'
import type { Channel } from '@rocketflare/shared/channels/index'
import { channelKeys, messageKeys } from '@rocketflare/shared/messaging/query-keys'
import Constants from 'expo-constants'
import { useCallback, useEffect, useMemo } from 'react'
import { useChannels } from '../conversations/channels'
import { changeChannel, dropFromList } from '../conversations/list'
import { channelReader } from '../server/read'
import { routes } from '../server/routes'
import { type HeldChannel, isGone, leftSince, readChannel, type Server, savedName } from './feed'
import { ECHO } from './params'

const { version, android } = Constants.expoConfig ?? {}
export const BUILD = `${version ?? ''}+${android?.versionCode ?? ''}`
const GONE: HeldChannel = { channel: null, savedAt: null }

/** The server, or what was saved. Nothing is saved from here: `useKeep` does that, from what is held. */
export function useServer(): Server {
  const { api, saved } = useMobile()
  return useMemo(
    () => ({
      get: path => api.request(path),
      build: BUILD,
      load: options => loadSaved({ ...options, saved, confirm: async () => false }),
    }),
    [api, saved]
  )
}

/** The person's own conversation with Echo, made on first use. `null`: Ask Echo is off. */
function useEcho(asked: boolean) {
  const { api, saved, confirm } = useMobile()
  return useQuery({
    queryKey: channelKeys.echo(),
    enabled: asked,
    queryFn: async (): Promise<Loaded<Channel> | null> => {
      try {
        return await loadSaved({
          saved,
          confirm,
          name: ECHO,
          schema: channelReader,
          ask: async () => channelReader.parse(await api.ask(routes.echo)),
        })
      } catch (error) {
        if (isGone(error)) return null
        throw error
      }
    },
    // Its id never changes. Off is asked about every time.
    staleTime: query => (query.state.data ? 'static' : 0),
  })
}

export function useConversation(asked: string | null) {
  const queries = useQueryClient()
  const { saved } = useMobile()
  const server = useServer()
  const { items, data: list } = useChannels()
  const echo = useEcho(asked === ECHO)
  const id = asked === ECHO ? (echo.data?.data.id ?? null) : asked
  const detail = useQuery({
    queryKey: channelKeys.detail(id ?? ''),
    enabled: id !== null,
    queryFn: () => readChannel(server, id ?? ''),
    refetchOnMount: 'always',
  })
  const answered = detail.isFetchedAfterMount && detail.data !== undefined
  const listed = items.find(one => one.id === id)
  const left = detail.data !== undefined && leftSince(detail.data, list && items)
  const gone =
    asked === null || echo.data === null || left || (answered && detail.data?.channel === null)

  /** Whichever request hears first that it is not there says so here. */
  const setGone = useCallback(() => {
    if (id) queries.setQueryData<HeldChannel>(channelKeys.detail(id), GONE)
  }, [queries, id])

  useEffect(() => {
    if (!gone || !id) return
    queries.removeQueries({ queryKey: messageKeys.pages(id) })
    queries.removeQueries({ queryKey: messageKeys.changes(id) })
    dropFromList(queries, id)
    void saved?.remove(savedName(id))
  }, [gone, id, queries, saved])

  const noteRead = useCallback(
    (change: (channel: Channel) => Channel) => {
      if (id) changeChannel(queries, id, change)
    },
    [queries, id]
  )

  const failed = asked === ECHO && !id ? echo : detail
  return {
    id,
    gone,
    // The list is kept up to date while other conversations are open, so until the server answers it
    // knows best what is unread.
    channel: (answered ? detail.data?.channel : (listed ?? detail.data?.channel)) ?? null,
    /** The server, or the saved copy, has said it is open to this person. */
    confirmed: answered,
    error: failed.isError ? failed.error : null,
    retry: () => void failed.refetch(),
    setGone,
    change: noteRead,
  }
}
