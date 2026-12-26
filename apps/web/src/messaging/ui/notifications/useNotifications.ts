/** Notification settings, this browser's state and a channel's level: queries and mutations. */
import { api, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import {
  type Channel,
  type ChannelListResponse,
  channelSchema,
} from '@rocketflare/shared/channels/index'
import {
  type NotifyLevel,
  notificationSettingsSchema,
  type UpdateNotificationSettings,
} from '@rocketflare/shared/notifications/index'
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { channelKeys, notificationKeys } from '../query-keys'
import { deviceState, NOTIFICATIONS_API, pushSupport, testDevice, turnOff, turnOn } from './push'

export function useNotificationSettings(enabled = true) {
  return useQuery({
    queryKey: notificationKeys.settings(),
    queryFn: () => api.get(`${NOTIFICATIONS_API}/settings`, { schema: notificationSettingsSchema }),
    enabled,
  })
}

export function useSaveNotificationSettings() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (body: UpdateNotificationSettings) =>
      api.put(`${NOTIFICATIONS_API}/settings`, body, { schema: notificationSettingsSchema }),
    onSuccess: settings => queryClient.setQueryData(notificationKeys.settings(), settings),
  })
}

export type PushState =
  | 'loading'
  | 'desktop'
  | 'ios'
  | 'unsupported'
  | 'no-server'
  | 'blocked'
  | 'on'
  | 'off'

/** This browser: what it can do and does, and the two clicks that change it. */
export function useThisBrowser({ enabled = true } = {}) {
  const support = pushSupport()
  const ready = enabled && support === 'ready'
  const userId = useAuth().user?.id
  const queryClient = useQueryClient()
  const settings = useNotificationSettings(ready)
  const device = useQuery({
    queryKey: notificationKeys.device(),
    queryFn: deviceState,
    enabled: ready,
    staleTime: 0,
    // A person may have just allowed it in the browser's settings.
    refetchOnWindowFocus: true,
  })
  const reread = () => queryClient.invalidateQueries({ queryKey: notificationKeys.device() })
  const publicKey = settings.data?.publicKey
  const on = useMutation({
    mutationFn: async () => {
      if (userId && publicKey) await turnOn(userId, publicKey)
    },
    onSettled: reread,
  })
  const off = useMutation({ mutationFn: turnOff, onSettled: reread })

  let state: PushState = 'loading'
  if (support !== 'ready') state = support
  else if (publicKey === null) state = 'no-server'
  else if (publicKey && device.data) state = device.data

  return { state, on, off, error: settings.error ?? device.error, retry: settings.refetch }
}

export const useTestDevice = () => useMutation({ mutationFn: testDevice })

function setLevel(queryClient: QueryClient, id: string, notify: NotifyLevel) {
  queryClient.setQueryData<Channel | null>(channelKeys.detail(id), channel =>
    channel ? { ...channel, notify } : channel
  )
  queryClient.setQueryData<ChannelListResponse>(channelKeys.list(), list =>
    list ? { items: list.items.map(c => (c.id === id ? { ...c, notify } : c)) } : list
  )
}

/** Shown at once, and put back when the server refuses. */
export function useSetNotify(channel: Channel) {
  const queryClient = useQueryClient()
  const { id } = channel
  const keys = [channelKeys.detail(id), channelKeys.list()]
  return useMutation({
    mutationFn: (level: NotifyLevel) =>
      api.put(`/api/messaging/channels/${id}/notify`, { level }, { schema: channelSchema }),
    onMutate: async level => {
      await Promise.all(keys.map(queryKey => queryClient.cancelQueries({ queryKey })))
      setLevel(queryClient, id, level)
      return { before: channel.notify }
    },
    onError: (_error, _level, context) => context && setLevel(queryClient, id, context.before),
    onSettled: () => Promise.all(keys.map(queryKey => queryClient.invalidateQueries({ queryKey }))),
  })
}
