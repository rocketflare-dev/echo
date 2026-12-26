/**
 * Realtime bridge: connects the singleton `websocketClient` once `useAuth()` is
 * authenticated AND has a tenant, reconnects when the tenant changes, disconnects on sign-out.
 * Every event becomes query invalidations through the app's `invalidationsFor` (`useContracts()`,
 * which adds every unit's `access.changed` roots to the kit's) — the client re-queries, it never
 * applies a payload as state — and a `notification.created` shows a toast. Components subscribe
 * to query state, never to the socket.
 *
 * An event sent while the socket was down is never sent again: when it opens, the queries marked
 * `meta: { refetchOnSocketOpen: true }` are invalidated.
 *
 * App edit (Echo), twice. That happens at the first opening too, not only after a loss: a query that
 * loaded before it has missed what came between. And a unit may take an event itself (extension
 * `realtime.handlers`, a `RealtimeHandler`): one that answers `true` has already brought its own
 * queries up to date, and nothing is invalidated.
 */
import type { RealtimeEvent } from '@rocketflare/kit-contracts/registry/realtime'
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useMemo } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useContracts, useKitUi } from '../../kit-ui'
import { websocketClient } from '../../streams/internal/websocketClient'
import { useWebSocketStore } from '../../streams/internal/websocketStore'
import { createRefresher } from '../../streams/refresher'
import { uiExtensionsOf } from '../plugins/plugin-extensions'
import { showToast } from '../shared/Toast'

/** `true`: the event is dealt with. Anything a handler is unsure of it leaves, and is read again. */
export type RealtimeHandler = (
  event: RealtimeEvent,
  held: { queryClient: QueryClient; userId: string }
) => boolean

function notificationTitle(event: RealtimeEvent): string {
  const payload = event.payload as { title?: unknown } | undefined
  return typeof payload?.title === 'string' && payload.title ? payload.title : 'New notification'
}

export function WebSocketProvider({ children }: { children: ReactNode }) {
  const { status, tenant, user } = useAuth()
  const userId = user?.id
  const { units } = useKitUi()
  const handlers = useMemo(
    () => uiExtensionsOf(units, 'realtime.handlers') as readonly RealtimeHandler[],
    [units]
  )
  const queryClient = useQueryClient()
  const { invalidationsFor } = useContracts().realtime
  const tenantId = status === 'authenticated' ? (tenant?.id ?? null) : null

  useEffect(() => {
    if (!tenantId) {
      websocketClient.disconnect()
      return
    }
    websocketClient.connect(tenantId)
    // Sign-out / tenant loss disconnects via the branch above; a tenant switch reconnects in place.
  }, [tenantId])

  useEffect(() => {
    const refresh = createRefresher(queryClient)
    return websocketClient.onEvent(event => {
      const taken =
        userId !== undefined && handlers.some(handle => handle(event, { queryClient, userId }))
      if (!taken) for (const queryKey of invalidationsFor(event)) void refresh(queryKey)
      if (event.type === 'notification.created') showToast(notificationTitle(event), 'info')
    })
  }, [queryClient, invalidationsFor, handlers, userId])

  useEffect(
    () =>
      useWebSocketStore.subscribe((state, previous) => {
        if (state.status !== 'open' || previous.status === 'open') return
        void queryClient.invalidateQueries({
          predicate: query => query.meta?.refetchOnSocketOpen === true,
        })
      }),
    [queryClient]
  )

  return <>{children}</>
}
