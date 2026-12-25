import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import { type Profile, profileSchema } from '@rocketflare/shared/profiles/index'
import { useQuery } from '@tanstack/react-query'
import { channelKeys } from '../query-keys'

/** One person's profile. `data === null`: the server shows nobody by this id. */
export function useProfile(userId: string) {
  return useQuery({
    queryKey: channelKeys.profile(userId),
    queryFn: async (): Promise<Profile | null> => {
      try {
        return await api.get(`/api/messaging/people/${encodeURIComponent(userId)}`, {
          schema: profileSchema,
          showErrorToast: false,
        })
      } catch (error) {
        // 400 is a link whose id is not one.
        if (error instanceof ApiError && [400, 404].includes(error.status)) return null
        throw error
      }
    },
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })
}
