/**
 * The live connection to the server, one per organisation, by the web app's rules: it comes back
 * after a growing, random wait, or at a random moment within five seconds when a new version of the
 * server closed it. An event sent while it is down is lost, so `opened` is the moment to ask again.
 */
import {
  type RealtimeEvent,
  realtimeEventSchema,
} from '@rocketflare/kit-contracts/registry/realtime'

export const HEARTBEAT_MS = 30_000
const FIRST_WAIT_MS = 1000
const LONGEST_WAIT_MS = 30_000
const NEW_VERSION = new Set([1001, 1012])

/** What is used of a `WebSocket`. */
export interface Socket {
  onopen: (() => void) | null
  onmessage: ((event: { data?: unknown }) => void) | null
  onclose: ((event: { code?: number; reason?: string }) => void) | null
  onerror: (() => void) | null
  send(text: string): void
  close(): void
}

export interface LiveSocketOptions {
  origin: string
  open(url: string): Socket
  opened(): void
  closed(): void
  /** It closed before it opened: the server is out of reach, or refuses this person. */
  refused(): void
  event(event: RealtimeEvent): void
  /** An event of a kind this app does not know: something has changed, and it cannot say what. */
  unknown?(): void
  random?(): number
}

export function waitBefore(attempt: number, random: () => number = Math.random): number {
  const most = Math.min(FIRST_WAIT_MS * 2 ** Math.max(0, attempt - 1), LONGEST_WAIT_MS)
  return Math.round(most / 2 + random() * (most / 2))
}

export function createLiveSocket(options: LiveSocketOptions) {
  const { origin, random = Math.random } = options
  let tenantId: string | null = null
  let socket: Socket | null = null
  let attempt = 0
  let again: ReturnType<typeof setTimeout> | undefined
  let beat: ReturnType<typeof setInterval> | undefined

  function drop() {
    clearTimeout(again)
    clearInterval(beat)
    again = undefined
    const old = socket
    socket = null
    if (!old) return
    old.onopen = old.onmessage = old.onclose = null
    // One that is closed while it connects still reports an error.
    old.onerror = () => {}
    old.close()
  }

  function connect() {
    let isOpen = false
    let alive = true
    const url = `${origin.replace(/^http/, 'ws')}/ws?tenantId=${encodeURIComponent(tenantId ?? '')}`
    const mine = options.open(url)
    socket = mine
    mine.onopen = () => {
      isOpen = true
      attempt = 0
      beat = setInterval(() => {
        // A phone that changed networks is not told that the old connection is gone.
        if (!alive) return lost({})
        alive = false
        mine.send('{"type":"ping"}')
      }, HEARTBEAT_MS)
      options.opened()
    }
    mine.onmessage = ({ data }) => {
      alive = true
      const event = read(data)
      if (event === undefined) options.unknown?.()
      else if (event && event.type !== 'ping') options.event(event)
    }
    const lost = ({ code = 0, reason = '' }: { code?: number; reason?: string }) => {
      if (socket !== mine) return
      drop()
      const newVersion = NEW_VERSION.has(code) || /upgraded|new version/i.test(reason)
      const wait = newVersion ? 100 + random() * 4900 : waitBefore(++attempt, random)
      again = setTimeout(connect, wait)
      if (isOpen) options.closed()
      else options.refused()
    }
    mine.onclose = lost
    // The close that follows says the rest.
    mine.onerror = () => {}
  }

  return {
    /** Does nothing when it is already connected, or waiting to be, for this organisation. */
    start(next: string) {
      if (tenantId === next && (socket || again)) return
      drop()
      tenantId = next
      attempt = 0
      connect()
    },
    stop() {
      drop()
      tenantId = null
      options.closed()
    },
  }
}

/** Null: no event, such as the answer to a ping. Undefined: an event from a newer server. */
function read(data: unknown): RealtimeEvent | null | undefined {
  if (typeof data !== 'string') return null
  try {
    const event = JSON.parse(data)
    if (typeof event?.tenantId !== 'string') return null
    return realtimeEventSchema.safeParse(event).data
  } catch {
    return null
  }
}
