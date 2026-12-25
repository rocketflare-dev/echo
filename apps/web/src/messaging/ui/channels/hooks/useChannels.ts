/** Channels, direct messages and their people: queries, mutations and what to forget. */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  browseChannelsResponseSchema,
  type Channel,
  type ChannelListResponse,
  type CreateChannel,
  channelListResponseSchema,
  channelMembersResponseSchema,
  channelSchema,
  peopleResponseSchema,
} from '@rocketflare/shared/channels/index'
import {
  keepPreviousData,
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useEffect } from 'react'
import { channelKeys, messageKeys } from '../../query-keys'

const BASE = '/api/messaging'
export const BROWSE_PAGE_SIZE = 20

export function useChannelList() {
  return useQuery({
    queryKey: channelKeys.list(),
    queryFn: () => api.get(`${BASE}/channels`, { schema: channelListResponseSchema }),
    meta: { refetchOnSocketOpen: true },
  })
}

/** The reader has read up to `seq`: shown at once, here and in the list. */
export function noteRead(queryClient: QueryClient, id: string, seq: number) {
  const read = (channel: Channel): Channel =>
    channel.id !== id || seq <= channel.lastReadSeq
      ? channel
      : { ...channel, lastReadSeq: seq, unread: channel.unread && seq < channel.lastSeq }
  queryClient.setQueryData<Channel | null>(channelKeys.detail(id), held => held && read(held))
  queryClient.setQueryData<ChannelListResponse>(
    channelKeys.list(),
    list => list && { items: list.items.map(read) }
  )
}

/** Forget everything held about a channel the caller may no longer open. */
function dropChannelContents(queryClient: QueryClient, id: string) {
  queryClient.removeQueries({ queryKey: messageKeys.pages(id) })
  queryClient.removeQueries({ queryKey: messageKeys.changes(id) })
  queryClient.removeQueries({ queryKey: channelKeys.members(id) })
  queryClient.setQueryData<ChannelListResponse>(channelKeys.list(), list =>
    list ? { items: list.items.filter(c => c.id !== id) } : list
  )
}

/** One channel. `data === null`: the server answered 404, and what was cached for it is gone. */
export function useChannel(id: string) {
  const queryClient = useQueryClient()
  const query = useQuery({
    queryKey: channelKeys.detail(id),
    queryFn: async (): Promise<Channel | null> => {
      try {
        return await api.get(`${BASE}/channels/${encodeURIComponent(id)}`, {
          schema: channelSchema,
        })
      } catch (error) {
        // Held as `null`, so it replaces whatever was cached under this key.
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })
  const gone = query.data === null
  useEffect(() => {
    if (gone) dropChannelContents(queryClient, id)
  }, [gone, id, queryClient])
  return query
}

export function useChannelMembers(id: string, enabled = true) {
  return useQuery({
    queryKey: channelKeys.members(id),
    queryFn: () =>
      api.get(`${BASE}/channels/${id}/members`, { schema: channelMembersResponseSchema }),
    enabled,
  })
}

export function useBrowseChannels(q: string, page: number) {
  return useQuery({
    queryKey: channelKeys.browse(q, page),
    queryFn: () => {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(BROWSE_PAGE_SIZE),
      })
      if (q) params.set('q', q)
      return api.get(`${BASE}/channels/browse?${params}`, { schema: browseChannelsResponseSchema })
    },
    placeholderData: keepPreviousData,
  })
}

export function usePeople(q: string, enabled = true) {
  return useQuery({
    enabled,
    queryKey: channelKeys.people(q),
    queryFn: () =>
      api.get(`${BASE}/people${q ? `?${new URLSearchParams({ q })}` : ''}`, {
        schema: peopleResponseSchema,
      }),
    placeholderData: keepPreviousData,
  })
}

/** A channel the server just answered with: held at once, and the lists read again. */
function useKeepChannel() {
  const queryClient = useQueryClient()
  return (channel: Channel) => {
    queryClient.setQueryData(channelKeys.detail(channel.id), channel)
    return queryClient.invalidateQueries({ queryKey: channelKeys.all })
  }
}

export function useCreateChannel() {
  const keep = useKeepChannel()
  return useMutation({
    // The form shows the refusal itself.
    mutationFn: (body: CreateChannel) =>
      api.post(`${BASE}/channels`, body, { schema: channelSchema, showErrorToast: false }),
    onSuccess: keep,
  })
}

/** `quiet`: the caller shows the refusal itself. */
export function useStartDirectMessage({ quiet = false } = {}) {
  const keep = useKeepChannel()
  return useMutation({
    mutationFn: (userIds: string[]) =>
      api.post(
        `${BASE}/direct-messages`,
        { userIds },
        { schema: channelSchema, showErrorToast: !quiet }
      ),
    onSuccess: keep,
  })
}

export function useJoinChannel() {
  const keep = useKeepChannel()
  return useMutation({
    mutationFn: (id: string) =>
      api.post(`${BASE}/channels/${id}/join`, undefined, { schema: channelSchema }),
    onSuccess: keep,
  })
}

/** `onLeft` runs first, so a private channel's page is closed before it is forgotten. */
export function useLeaveChannel(onLeft: () => void) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (channel: Channel) => api.post(`${BASE}/channels/${channel.id}/leave`),
    onSuccess: (_, channel) => {
      // A public channel stays readable; a private one is as if it never was.
      if (channel.kind !== 'public') {
        onLeft()
        queryClient.setQueryData(channelKeys.detail(channel.id), null)
        dropChannelContents(queryClient, channel.id)
      }
      return queryClient.invalidateQueries({ queryKey: channelKeys.all })
    },
  })
}

export function useAddMembers(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userIds: string[]) =>
      api.post(
        `${BASE}/channels/${id}/members`,
        { userIds },
        { schema: channelMembersResponseSchema }
      ),
    onSuccess: members => {
      queryClient.setQueryData(channelKeys.members(id), members)
      return queryClient.invalidateQueries({ queryKey: channelKeys.all })
    },
  })
}

export function useRemoveMember(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (userId: string) => api.delete(`${BASE}/channels/${id}/members/${userId}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: channelKeys.all }),
  })
}
