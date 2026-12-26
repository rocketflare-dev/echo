/** A channel's settings and picture: the query and what changes them. */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  CHANNEL_PICTURE_TARGET,
  type ChannelSettings,
  channelPictureSchema,
  channelSettingsSchema,
  type UpdateChannel,
} from '@rocketflare/shared/channel-settings/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { channelKeys, channelSettingsKey } from '../../query-keys'

const channelPath = (id: string) => `/api/messaging/channels/${encodeURIComponent(id)}`

/** `data === null`: the server answered 404. */
export function useChannelSettings(id: string, enabled: boolean) {
  return useQuery({
    queryKey: channelSettingsKey(id),
    queryFn: async (): Promise<ChannelSettings | null> => {
      try {
        return await api.get(`${channelPath(id)}/settings`, { schema: channelSettingsSchema })
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) return null
        throw error
      }
    },
    enabled,
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })
}

export function useUpdateChannel(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    // The form shows the refusal itself.
    mutationFn: (change: UpdateChannel) =>
      api.patch(channelPath(id), change, {
        schema: channelSettingsSchema,
        showErrorToast: false,
      }),
    onSuccess: saved => {
      queryClient.setQueryData(channelSettingsKey(id), saved)
      return queryClient.invalidateQueries({ queryKey: channelKeys.all })
    },
  })
}

/** A file to set as the picture, or `null` to remove the one there is. */
export function useChannelPicture(id: string) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (file: File | null) => {
      if (!file) return api.delete(`${channelPath(id)}/picture`, undefined, quiet)
      await api.upload(CHANNEL_PICTURE_TARGET, file, {
        fields: { channelId: id },
        schema: channelPictureSchema,
        ...quiet,
      })
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: channelKeys.all }),
  })
}
const quiet = { showErrorToast: false }
