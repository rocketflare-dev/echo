/**
 * Realtime bridge: connects the singleton `websocketClient` once `useAuth()` is
 * authenticated AND has a tenant, reconnects when the tenant changes, disconnects on sign-out.
 * Every event becomes query invalidations through the app's `invalidationsFor` (`useContracts()`,
 * which adds every unit's `access.changed` roots to the kit's) — the client re-queries, it never
 * applies a payload as state — and a `notification.created` shows a toast. Components subscribe
 * to query state, never to the socket.
 *
 * An event sent while no socket was open is lost, so each time one opens, the queries marked
 * `meta: { refetchOnSocketOpen: true }` are invalidated and ask for what they missed.
 *
 * App edit (Echo): a unit may take an event itself (extension `realtime.handlers`, a `RealtimeHandler`). One
 * that answers `true` has already brought its own queries up to date, and nothing is invalidated.
 *
 * Events that come faster than a refetch takes are coalesced: the refetch under way finishes, then
 * one more runs. Invalidating for each would cancel it every time, and show nothing until they stop.
 */
import type { RealtimeEvent } from '@rocketflare/kit-contracts/registry/realtime'
import { type QueryClient, useQueryClient } from '@tanstack/react-query'
import { type ReactNode, useEffect, useMemo } from 'react'
import { useAuth } from '../../hooks/useAuth'
import { useContracts, useKitUi } from '../../kit-ui'
import { websocketClient } from '../../streams/internal/websocketClient'
import { useWebSocketStore } from '../../streams/internal/websocketStore'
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

/** A refetch that takes longer than this no longer holds back the next. */
const REFRESH_PATIENCE_MS = 5000

/** Invalidates a key now or, while its last refresh is under way, once after it. */
function createRefresher(queryClient: QueryClient) {
  /** Key → whether an event came since its refresh began. */
  const underWay = new Map<string, boolean>()
  return async (queryKey: string[]) => {
    const id = JSON.stringify(queryKey)
    if (underWay.has(id)) {
      underWay.set(id, true)
      return
    }
    do {
      // A first load cannot be started over, only joined, and may have been answered before this event.
      const joins = queryClient
        .getQueryCache()
        .findAll({ queryKey, fetchStatus: 'fetching' })
        .some(query => query.state.data === undefined)
      underWay.set(id, joins)
      const refreshed = queryClient.invalidateQueries({ queryKey })
      // Nothing on screen reads it, so there is no refetch to wait for.
      if (queryClient.isFetching({ queryKey }) === 0) break
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([
        refreshed,
        new Promise(resolve => {
          timer = setTimeout(resolve, REFRESH_PATIENCE_MS)
        }),
      ])
      clearTimeout(timer)
    } while (underWay.get(id))
    underWay.delete(id)
  }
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
