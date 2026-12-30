/** Asks who is active, says that this person is using Echo, and takes out what has ended. Nothing else asks. */
import { useMobile, useQuery, useQueryClient } from '@rocketflare/plugin-mobile/native'
import { presenceKeys } from '@rocketflare/shared/messaging/query-keys'
import { type HeldPresence, heldOf, nextEnd, withoutEnded } from '@rocketflare/shared/presence/held'
import { ACTIVE_AGAIN_MS } from '@rocketflare/shared/presence/index'
import { useEffect } from 'react'
import { AppState } from 'react-native'
import { presenceReader } from '../server/read'
import { routes } from '../server/routes'

/** A longer timer than this fires at once. */
const TIMER_MAX = 2 ** 31 - 1

export function PresenceKeeper() {
  const { api, offline } = useMobile()
  const queries = useQueryClient()
  const { data } = useQuery({
    queryKey: presenceKeys.list(),
    queryFn: async (): Promise<HeldPresence> =>
      heldOf(presenceReader.parse(await api.ask(routes.presence))),
    // An older server has none: nothing is shown.
    retry: false,
    staleTime: Number.POSITIVE_INFINITY,
    gcTime: Number.POSITIVE_INFINITY,
  })
  const hidden = data?.mine.hidden

  // The app in front of somebody is Echo in use: a phone left alone turns its screen off.
  useEffect(() => {
    if (hidden !== false || offline) return
    let next = 0
    const say = () => {
      if (AppState.currentState !== 'active' || Date.now() < next) return
      next = Date.now() + ACTIVE_AGAIN_MS
      api.ask(routes.sayActive).catch(() => {
        next = 0
      })
    }
    say()
    const timer = setInterval(say, 30_000)
    const sub = AppState.addEventListener('change', say)
    return () => {
      clearInterval(timer)
      sub.remove()
    }
  }, [hidden, offline, api])

  useEffect(() => {
    const end = data ? nextEnd(data) : Number.POSITIVE_INFINITY
    if (end === Number.POSITIVE_INFINITY) return
    const timer = setTimeout(
      () =>
        queries.setQueryData<HeldPresence>(
          presenceKeys.list(),
          held => held && (withoutEnded(held, Date.now()) ?? held)
        ),
      Math.min(Math.max(0, end - Date.now()) + 50, TIMER_MAX)
    )
    return () => clearTimeout(timer)
  }, [queries, data])

  return null
}
