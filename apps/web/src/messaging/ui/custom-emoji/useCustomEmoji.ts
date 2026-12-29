/** The workspace's own emoji (`@rocketflare/shared/custom-emoji`): one list, asked once and kept by its nudge. */
import { api } from '@rocketflare/kit-sdk/ui-kit'
import {
  type CustomEmoji,
  type CustomEmojiList,
  customEmojiListSchema,
} from '@rocketflare/shared/custom-emoji/index'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'
import { useIsGuest } from '../guests/useIsGuest'
import { customEmojiKeys } from '../query-keys'

export const EMOJI_URL = '/api/messaging/emoji'
/** No nudge reaches a guest, so theirs is read again once it is this old and the window is come back to. */
const GUEST_STALE_MS = 60_000

export function useCustomEmoji(enabled = true) {
  const guest = useIsGuest()
  return useQuery({
    queryKey: customEmojiKeys.list(),
    queryFn: () => api.get(EMOJI_URL, { schema: customEmojiListSchema, showErrorToast: false }),
    enabled,
    staleTime: guest ? GUEST_STALE_MS : Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
    // Many rows draw from it: one that failed is not asked for again by each that appears.
    retryOnMount: false,
    refetchOnMount: !guest,
    refetchOnWindowFocus: guest,
    meta: { refetchOnSocketOpen: true },
  })
}

const maps = new WeakMap<readonly CustomEmoji[], ReadonlyMap<string, CustomEmoji>>()
/** Made once for each answer, however many rows ask. */
export function emojiByName(items: readonly CustomEmoji[]) {
  let map = maps.get(items)
  if (!map) {
    map = new Map(items.map(one => [one.name, one]))
    maps.set(items, map)
  }
  return map
}

export function useFindCustomEmoji() {
  const items = useCustomEmoji().data?.items
  return useCallback((name: string) => (items ? emojiByName(items).get(name) : undefined), [items])
}

export function useRemoveEmoji() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`${EMOJI_URL}/${id}`),
    onSuccess: (_, id) => {
      client.setQueryData<CustomEmojiList>(
        customEmojiKeys.list(),
        held => held && { ...held, items: held.items.filter(one => one.id !== id) }
      )
    },
  })
}
