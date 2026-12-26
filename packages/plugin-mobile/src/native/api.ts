/** The app's own requests: the kit's route contracts over the session cookie the web screens share. */
import { apiErrorSchema } from '@rocketflare/kit-contracts/errors'
import type {
  AnyRouteContract,
  PathParams,
  RouteBody,
  RouteQuery,
  RouteResponse,
} from '@rocketflare/kit-contracts/routes/contract'
import { fetch } from 'expo/fetch'
import { CLIENT_API_HEADER, CLIENT_API_VERSION } from '../contracts/client-api'
import { ApiError, OfflineError, type Watch } from './errors'
import { requestPath } from './request-path'
import { createSseReader } from './sse'

const TIMEOUT_MS = 20_000
/** How the kit answers an address it has no route for. What is absent, or not this person's, is said otherwise. */
const NO_ROUTE = /^Not found: \//
const SERVER_TOO_OLD = 'The server does not have this yet. It may be older than this app.'

interface Send {
  method?: string
  body?: unknown
  signal?: AbortSignal
  /** Asked once it has stopped: whether that was a time limit, and not a person. */
  timed?: () => boolean
  redirect?: 'manual'
}

export interface CallOptions<C extends AnyRouteContract> {
  params?: PathParams<C['path']>
  query?: RouteQuery<C>
  body?: RouteBody<C>
  timeoutMs?: number
}

export type MobileApi = ReturnType<typeof createApi>

export function createApi(origin: string, watch: () => Watch) {
  async function send(path: string, accept: string, options: Send) {
    const { method = 'GET', body, signal, timed, redirect } = options
    const watcher = watch()
    const res = await fetch(origin + path, {
      method,
      credentials: 'include',
      redirect,
      signal,
      headers: {
        Accept: accept,
        // Whatever a route lets a browser keep: the phone's own cache is plain text, and sign-out
        // does not empty it.
        'Cache-Control': 'no-store',
        [CLIENT_API_HEADER]: CLIENT_API_VERSION,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }).catch(error => {
      if (signal?.aborted && !timed?.()) throw error
      watcher.offline()
      throw new OfflineError()
    })
    if (res.status === 401) watcher.refused()
    else watcher.answered()
    if (res.ok) return res
    const said = apiErrorSchema.safeParse(await res.json().catch(() => null))
    if (res.status === 404 && (!said.success || NO_ROUTE.test(said.data.error)))
      throw new ApiError(404, SERVER_TOO_OLD, 'unknown_route', true)
    throw said.success
      ? new ApiError(res.status, said.data.error, said.data.code)
      : new ApiError(res.status, `The server answered ${res.status}. Try again.`)
  }

  /** A JSON request, its answer unread: null when there is no body. */
  async function request(
    path: string,
    {
      timeoutMs = TIMEOUT_MS,
      ...options
    }: Omit<Send, 'signal' | 'timed'> & { timeoutMs?: number } = {}
  ): Promise<unknown> {
    const limit = new AbortController()
    const timer = setTimeout(() => limit.abort(), timeoutMs)
    try {
      const { signal } = limit
      const res = await send(path, 'application/json', { ...options, signal, timed: () => true })
      const text = await res.text().catch(() => {
        throw new OfflineError()
      })
      return text ? JSON.parse(text) : null
    } finally {
      clearTimeout(timer)
    }
  }

  /** One contract's call, its answer unread: for an app that reads it more leniently than the contract. */
  const ask = <C extends AnyRouteContract>(route: C, options: CallOptions<C> = {}) =>
    request(requestPath(route, options.params, options.query), {
      method: route.method,
      body: options.body,
      timeoutMs: options.timeoutMs,
    })

  /** One contract's call. A contract built from the app's agents or roles needs `ask`. */
  async function call<C extends AnyRouteContract>(
    route: C,
    options: CallOptions<C> = {}
  ): Promise<RouteResponse<C>> {
    if (typeof route.response === 'function') throw new Error(`${route.id}: use ask()`)
    const answer = await ask(route, options)
    return route.response?.parse(answer) as RouteResponse<C>
  }

  /** A server-sent event stream: `onData` gets each event's data, until it ends or is aborted. */
  async function stream(
    path: string,
    { body, signal, onData }: { body?: unknown; signal: AbortSignal; onData(data: string): void }
  ): Promise<void> {
    // The kit answers a chat turn in AG-UI's binary form unless it is asked for this one.
    const res = await send(path, 'text/event-stream', { method: 'POST', body, signal })
    const reader = res.body?.getReader()
    if (!reader) throw new OfflineError()
    const decoder = new TextDecoder()
    const read = createSseReader()
    for (;;) {
      const { done, value } = await reader.read().catch(error => {
        throw signal.aborted ? error : new OfflineError()
      })
      if (done) return
      for (const data of read(decoder.decode(value, { stream: true }))) onData(data)
    }
  }

  /**
   * A file's bytes as they come, for a file that is too large to hold: `onBytes` is waited for. No byte
   * for as long as a request may take counts as no connection. It follows no redirect.
   */
  async function download(
    path: string,
    { signal, onBytes }: { signal?: AbortSignal; onBytes(bytes: Uint8Array): void | Promise<void> }
  ): Promise<void> {
    if (signal?.aborted) throw new Error('Stopped')
    const limit = new AbortController()
    const stop = () => limit.abort()
    signal?.addEventListener('abort', stop)
    let timer: ReturnType<typeof setTimeout> | undefined
    const inTime = async <T>(work: Promise<T>) => {
      timer = setTimeout(stop, TIMEOUT_MS)
      return work.finally(() => clearTimeout(timer))
    }
    const timed = () => !signal?.aborted
    try {
      const res = await inTime(
        send(path, '*/*', { signal: limit.signal, timed, redirect: 'manual' })
      )
      const reader = res.body?.getReader()
      if (!reader) throw new OfflineError()
      for (;;) {
        const { done, value } = await inTime(reader.read()).catch(error => {
          throw signal?.aborted ? error : new OfflineError()
        })
        if (done) return
        await onBytes(value)
      }
    } finally {
      signal?.removeEventListener('abort', stop)
      // An answer nobody reads to its end.
      stop()
    }
  }

  return { origin, request, ask, call, stream, download }
}
