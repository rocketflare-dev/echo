/**
 * Mounted once by `App.tsx`, under the extension `app.root`: asks who is active, says that the reader is using Echo, and takes out
 * what has ended. A page nobody touches says nothing, so its reader is away ten minutes after they last did.
 */
import { api, useAuth } from '@rocketflare/kit-sdk/ui-kit'
import { useNavGuard } from '@rocketflare/kit-sdk/ui-wiring'
import { MESSAGING_CHANNEL_SUBJECT, MESSAGING_ID } from '@rocketflare/shared/messaging/index'
import { type HeldPresence, nextEnd, withoutEnded } from '@rocketflare/shared/presence/held'
import { ACTIVE_AGAIN_MS } from '@rocketflare/shared/presence/index'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { useBlocks } from '../blocking/useBlocks'
import { presenceKeys } from '../query-keys'
import { PRESENCE_URL, presenceQuery } from './usePresence'

const USES = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'focus'] as const
/** After one that failed. */
const RETRY_MS = 30_000
/** A longer timer than this fires at once. */
const TIMER_MAX = 2 ** 31 - 1

export function PresenceKeeper() {
  const { status, tenant, user } = useAuth()
  const may = useNavGuard()([
    { domain: MESSAGING_ID },
    { action: 'read', subject: MESSAGING_CHANNEL_SUBJECT },
  ])
  // `support` is a platform admin visiting: they are nobody's colleague here.
  if (status !== 'authenticated' || !user || !tenant || tenant.role === 'support' || !may)
    return null
  return <Keeper key={`${user.id}:${tenant.id}`} />
}

function Keeper() {
  const client = useQueryClient()
  const { data } = useQuery(presenceQuery)
  // A status is not shown until it is known whom the reader has blocked.
  useBlocks()
  const hidden = data?.mine.hidden

  useEffect(() => {
    if (hidden !== false) return
    let next = 0
    const used = () => {
      if (document.visibilityState !== 'visible' || Date.now() < next) return
      next = Date.now() + ACTIVE_AGAIN_MS
      api.post(`${PRESENCE_URL}/active`, undefined, { showErrorToast: false }).catch(() => {
        next = Date.now() + RETRY_MS
      })
    }
    used()
    const quietly = { passive: true, capture: true }
    for (const name of USES) window.addEventListener(name, used, quietly)
    document.addEventListener('visibilitychange', used)
    return () => {
      for (const name of USES) window.removeEventListener(name, used, quietly)
      document.removeEventListener('visibilitychange', used)
    }
  }, [hidden])

  useEffect(() => {
    const end = data ? nextEnd(data) : Number.POSITIVE_INFINITY
    if (end === Number.POSITIVE_INFINITY) return
    const timer = setTimeout(
      () =>
        client.setQueryData<HeldPresence>(
          presenceKeys.list(),
          held => held && (withoutEnded(held, Date.now()) ?? held)
        ),
      Math.min(Math.max(0, end - Date.now()) + 50, TIMER_MAX)
    )
    return () => clearTimeout(timer)
  }, [client, data])

  return null
}
