/** Inviting someone from outside to a private channel, and the invitations still waiting. */
import { ApiError, api } from '@rocketflare/kit-sdk/ui-kit'
import {
  GUESTS_CANNOT,
  GUESTS_IN_CHANNELS_ONLY,
  guestInvitationsSchema,
  guestInvitedSchema,
} from '@rocketflare/shared/guests/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { channelKeys, guestKeys } from '../query-keys'

const url = (channelId: string) => `/api/messaging/channels/${channelId}/guests`
const QUIET = { showErrorToast: false } as const

export const useGuestInvitations = (channelId: string) =>
  useQuery({
    queryKey: guestKeys.waiting(channelId),
    queryFn: () => api.get(url(channelId), { schema: guestInvitationsSchema }),
    refetchOnMount: 'always',
    meta: { refetchOnSocketOpen: true },
  })

export function useInviteGuest(channelId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (email: string) =>
      api.post(url(channelId), { email }, { schema: guestInvitedSchema, ...QUIET }),
    onSuccess: ({ outcome }) => {
      // Added at once: the channel has a member more, and perhaps its first guest.
      if (outcome === 'added') void client.invalidateQueries({ queryKey: channelKeys.all })
      return client.invalidateQueries({ queryKey: guestKeys.all })
    },
  })
}

export const useResendInvitation = (channelId: string) =>
  useMutation({
    mutationFn: (id: string) => api.post(`${url(channelId)}/${id}/resend`, undefined, QUIET),
  })

export function useWithdrawInvitation(channelId: string) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`${url(channelId)}/${id}`, undefined, QUIET),
    onSettled: () => client.invalidateQueries({ queryKey: guestKeys.all }),
  })
}

/** A refusal in the reader's words. */
export function refusalWords(error: unknown): string {
  if (!(error instanceof ApiError)) return 'That did not work. Try again.'
  if (error.code === 'already_member')
    return 'That address already belongs to someone on this workspace’s team. Use Add people.'
  if (error.code === 'already_invited')
    return 'That address is already invited to join the workspace’s team, so it cannot be a guest too.'
  if (error.code === GUESTS_CANNOT) return 'Guests cannot invite people.'
  if (error.code === GUESTS_IN_CHANNELS_ONLY)
    return 'Guests are invited to a channel, not to a direct message.'
  if (error.status === 429) return 'Too many invitations just now. Wait a while, then try again.'
  if (error.code === 'not_in_channel') return 'Join this channel first, then invite people to it.'
  if (error.status === 403) return 'You cannot invite people to this channel.'
  if (error.status === 404) return 'This is no longer there. Close this and look again.'
  return 'That did not work. Try again.'
}
