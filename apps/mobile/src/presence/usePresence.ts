import { useMobile, useQuery } from '@rocketflare/plugin-mobile/native'
import { presenceKeys } from '@rocketflare/shared/messaging/query-keys'
import type { HeldPresence } from '@rocketflare/shared/presence/held'
import { useBlocks } from '../blocking/useBlocks'

/**
 * One person's, from what `PresenceKeeper` holds: it never asks. `null`: not known, as without a connection. A status is its
 * person's own words, so someone the reader has blocked has none here.
 */
export function usePresence(userId: string | null | undefined) {
  const { offline } = useMobile()
  const { ids, settled } = useBlocks()
  const { data } = useQuery<HeldPresence>({ queryKey: presenceKeys.list(), enabled: false })
  if (!data || !userId || offline) return null
  const one = data.people[userId]
  return {
    active: Boolean(one?.activeUntil),
    status: settled && !ids.has(userId) ? (one?.status ?? null) : null,
  }
}
