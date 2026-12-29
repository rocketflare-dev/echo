/** A community channel's page, its guests and who was removed (`@rocketflare/shared/community`). */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  type CommunitySettings,
  communityPeopleSchema,
  communitySettingsSchema,
  type UpdateCommunity,
} from '@rocketflare/shared/community/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { channelKeys, communityKeys } from '../query-keys'

const path = (channelId: string) => `/api/messaging/channels/${channelId}/community`

export function useCommunitySettings(channelId: string) {
  return useQuery({
    queryKey: communityKeys.settings(channelId),
    queryFn: () => api.get(path(channelId), { schema: communitySettingsSchema }),
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })
}

export function useUpdateCommunity(channelId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (change: UpdateCommunity) =>
      api.patch(path(channelId), change, {
        schema: communitySettingsSchema,
        // The form shows the refusal itself.
        showErrorToast: false,
      }),
    onSuccess: (saved: CommunitySettings) =>
      client.setQueryData(communityKeys.settings(channelId), saved),
  })
}

export function useCommunityPeople(channelId: string, enabled: boolean) {
  return useQuery({
    queryKey: communityKeys.people(channelId),
    queryFn: () => api.get(`${path(channelId)}/people`, { schema: communityPeopleSchema }),
    enabled,
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })
}

/** Both lists and the channels, which say who may send files and who is in. */
function useReadAgain() {
  const client = useQueryClient()
  return () =>
    Promise.all([
      client.invalidateQueries({ queryKey: communityKeys.all }),
      client.invalidateQueries({ queryKey: channelKeys.all }),
    ])
}

export function useAllowFiles(channelId: string) {
  const readAgain = useReadAgain()
  return useMutation({
    mutationFn: ({ userId, allowed }: { userId: string; allowed: boolean }) =>
      api.put(`${path(channelId)}/people/${userId}/files`, { allowed }),
    onSuccess: readAgain,
  })
}

export function useLetBackIn(channelId: string) {
  const readAgain = useReadAgain()
  return useMutation({
    mutationFn: (userId: string) => api.delete(`${path(channelId)}/removed/${userId}`),
    onSuccess: readAgain,
  })
}
