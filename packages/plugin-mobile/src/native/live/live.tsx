/**
 * Keeps what is on screen up to date while the app is in front. An event names what changed, and the
 * queries whose key starts with that name are asked for again. In the background there is no
 * connection: the phone would drop it, and it would cost battery. So everything on screen is asked
 * for again each time it opens.
 */
import { buildRealtime, type RealtimeEvent } from '@rocketflare/kit-contracts/registry/realtime'
import { useQueryClient } from '@tanstack/react-query'
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { AppState } from 'react-native'
import { INBOX_KEY } from '../inbox'
import { useMobile } from '../session'
import { createRefresher, createSeldom } from './refresher'
import { createLiveSocket, type Socket } from './socket'

/** `true`: the screen has taken the change in by itself, and nothing is asked for again. */
export type LiveHandler = (event: RealtimeEvent) => boolean

interface Live {
  connected: boolean
  handlers: Set<LiveHandler>
}

const Context = createContext<Live | null>(null)

/** Whether changes arrive by themselves now. */
export const useLive = (): boolean => useContext(Context)?.connected ?? false

/** Sees each event first, for a screen that can use what it carries. */
export function useLiveEvents(handler: LiveHandler) {
  const handlers = useContext(Context)?.handlers
  const latest = useRef(handler)
  useLayoutEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    if (!handlers) return
    const call: LiveHandler = event => latest.current(event)
    handlers.add(call)
    return () => {
      handlers.delete(call)
    }
  }, [handlers])
}

const { invalidationsFor } = buildRealtime([])
/** Everything on screen is asked for again for an event nobody here knows, so not at each of many. */
const UNKNOWN_MS = 10_000

export function LiveProvider({ children }: { children: ReactNode }) {
  const { api, state, refresh } = useMobile()
  const queries = useQueryClient()
  const tenantId = state.status === 'signed-in' ? state.session.tenant?.id : undefined
  const [connected, setConnected] = useState(false)
  const [handlers] = useState(() => new Set<LiveHandler>())

  useEffect(() => {
    if (!tenantId) return
    const ask = createRefresher(queries)
    const all = createSeldom(() => void queries.invalidateQueries(), UNKNOWN_MS)
    const live = createLiveSocket({
      origin: api.origin,
      open: url => new WebSocket(url) as unknown as Socket,
      opened() {
        setConnected(true)
        void queries.invalidateQueries()
      },
      closed: () => setConnected(false),
      // The session may have ended, or the membership.
      refused: () => void refresh(),
      unknown: all.ask,
      event(event) {
        // Every one of them sees it, so no `some`.
        const taken = [...handlers].filter(handle => handle(event)).length > 0
        if (taken) return
        for (const key of invalidationsFor(event)) {
          if (key[0] === 'auth') void refresh()
          else void ask(key[0] === 'notifications' ? INBOX_KEY : key)
        }
      },
    })
    const follow = (now: string | null | undefined) => {
      if (now === 'active') live.start(tenantId)
      // Not for `inactive`: an iPhone says that for a glance at its notifications.
      else if (now === 'background') live.stop()
    }
    follow(AppState.currentState)
    const sub = AppState.addEventListener('change', follow)
    return () => {
      sub.remove()
      all.stop()
      live.stop()
    }
  }, [api, tenantId, queries, refresh, handlers])

  const value = useMemo(() => ({ connected, handlers }), [connected, handlers])
  return <Context value={value}>{children}</Context>
}
