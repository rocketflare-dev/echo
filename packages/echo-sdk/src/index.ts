/** Post messages and cards into Echo, as an app, with that app's key. The key belongs on a server. */
import type { Card, CardBuilder } from './card.js'
import { EchoError } from './error.js'

export { type Card, CardBuilder, type CardIcon, type CardTone, card } from './card.js'
export { EchoError } from './error.js'
export { escape } from './escape.js'

export interface EchoOptions {
  /** Echo's own address, such as `https://echo.example.com`. */
  url: string
  /** The app's key, shown once when the app is made or given a new one. */
  key: string
  fetch?: typeof fetch
  /** For each try. Default 10 000. */
  timeoutMs?: number
}

export interface Post {
  /** A channel's id or name. May be left out by an app with one channel. */
  channel?: string
  /** Words with Echo's marks, shown over the card. Put anybody else's words through `escape()`. */
  text?: string
  card?: Card | CardBuilder
  /**
   * Your own name for this message, with no spaces, such as `deploy-42`. Posting it again changes the
   * message, quietly. With one, a failed `post` is tried again.
   */
  key?: string
  /** Reply in the thread of your message with this `key`. */
  threadKey?: string
  /** Mention everyone in the channel, if the app may notify. */
  urgent?: boolean
}

export interface Posted {
  id: string
  /** The message's address in Echo. */
  url: string
  /** False when a message with this `key` was there and was changed. */
  created: boolean
  /** It counted as a mention of everyone in the channel. */
  notified: boolean
}

export interface Me {
  workspace: { name: string }
  app: { id: string; name: string; mayNotify: boolean }
  channels: { id: string; name: string }[]
}

export interface Echo {
  /** `card` or `text`, or both. */
  post(post: Post): Promise<Posted>
  /** Takes away your message with this `key`. No error when there is none. */
  remove(key: string, options?: { channel?: string }): Promise<void>
  /** The workspace, this app and its channels: a check that the address and key are right. */
  me(): Promise<Me>
}

const MAX_TRIES = 3
const TIMEOUT_MS = 10_000
const BACKOFF_MS = 500
/** The longest wait between tries, whatever `Retry-After` asks. */
const MAX_WAIT_MS = 10_000

const LOCAL = new Set(['localhost', '127.0.0.1', '[::1]'])

function baseOf(url: string): string {
  let parsed: URL | undefined
  try {
    parsed = new URL(url)
  } catch {
    parsed = undefined
  }
  const safe =
    parsed &&
    (parsed.protocol === 'https:' || (parsed.protocol === 'http:' && LOCAL.has(parsed.hostname)))
  if (!parsed || !safe || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new EchoError(
      "`url` must be Echo's https address (http only for localhost), with nothing after the path",
      'bad_url'
    )
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}/api/hooks/messaging/apps/v1`
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isPosted = (value: unknown): value is Posted =>
  isObject(value) &&
  typeof value.id === 'string' &&
  typeof value.url === 'string' &&
  typeof value.created === 'boolean' &&
  typeof value.notified === 'boolean'

const isMe = (value: unknown): value is Me =>
  isObject(value) &&
  isObject(value.workspace) &&
  isObject(value.app) &&
  Array.isArray(value.channels)

/** `Retry-After`, in seconds or as a date, in milliseconds. */
function retryAfter(header: string | null): number | undefined {
  if (!header) return undefined
  if (/^\d+$/.test(header.trim())) return Number(header) * 1000
  const date = Date.parse(header)
  return Number.isNaN(date) ? undefined : Math.max(0, date - Date.now())
}

/** One failed try, and how long it asked to be left. */
interface Failure {
  error: EchoError
  wait?: number | undefined
}

export function createEcho(options: EchoOptions): Echo {
  const base = baseOf(options.url)
  const key = options.key.trim()
  // Anything else would be quoted back, key and all, by the error `fetch` throws.
  if (!/^[\x21-\x7e]+$/.test(key)) throw new EchoError("`key` is not an app's key", 'bad_key')
  const timeoutMs = options.timeoutMs ?? TIMEOUT_MS
  // Never called as a method: a Worker's `fetch` refuses that.
  const send = options.fetch ?? fetch

  async function attempt(method: string, path: string, body: string | undefined) {
    const signal = AbortSignal.timeout(timeoutMs)
    const lost = (): Failure => ({
      error: signal.aborted
        ? new EchoError(`Echo did not answer within ${timeoutMs} ms`, 'timeout', 0, true)
        : new EchoError('Echo could not be reached', 'network', 0, true),
    })
    const headers: Record<string, string> = { authorization: `Bearer ${key}` }
    if (body !== undefined) headers['content-type'] = 'application/json'
    let response: Awaited<ReturnType<typeof fetch>>
    let text: string
    try {
      // `manual`, so that the key is never sent on to wherever a redirect points.
      response = await send(`${base}${path}`, {
        method,
        headers,
        redirect: 'manual',
        signal,
        ...(body !== undefined && { body }),
      })
      text = await response.text()
    } catch {
      // What was thrown is dropped: it may quote the request.
      return lost()
    }
    const { status } = response
    let json: unknown
    try {
      json = JSON.parse(text)
    } catch {
      json = undefined
    }
    if (status >= 200 && status < 300) return { status, json }
    if (status === 0 || (status >= 300 && status < 400)) {
      return {
        error: new EchoError(
          'Echo answered with a redirect, which is not followed: check `url`',
          'redirect',
          status
        ),
      }
    }
    const said = isObject(json) ? json : {}
    const code =
      typeof said.code === 'string' && /^\w{1,64}$/.test(said.code) ? said.code : `http_${status}`
    const message =
      typeof said.error === 'string'
        ? said.error.replaceAll(key, '[key]').slice(0, 300)
        : `Echo answered ${status}`
    const retryable = status === 429 || status >= 500
    return {
      error: new EchoError(message, code.replaceAll(key, '[key]'), status, retryable),
      wait: retryAfter(response.headers.get('retry-after')),
    }
  }

  async function request(method: string, path: string, body: string | undefined, again: boolean) {
    for (let tries = 1; ; tries++) {
      const result = await attempt(method, path, body)
      if (!('error' in result)) return result
      if (!again || !result.error.retryable || tries >= MAX_TRIES) throw result.error
      const wait = Math.min(result.wait ?? BACKOFF_MS * 2 ** (tries - 1), MAX_WAIT_MS)
      await new Promise(resolve => setTimeout(resolve, wait))
    }
  }

  const unreadable = (status: number) =>
    new EchoError("The answer was not Echo's: check `url`", 'bad_response', status)

  return {
    async post(post) {
      // Without a `key` a second try could post a second message.
      const { status, json } = await request('POST', '/messages', JSON.stringify(post), !!post.key)
      if (!isPosted(json)) throw unreadable(status)
      return json
    },
    async remove(messageKey, { channel } = {}) {
      // `.` and `..` are read as parts of the path, however they are written.
      if (!messageKey || messageKey === '.' || messageKey === '..') {
        throw new EchoError('That is not the `key` of a message', 'bad_input')
      }
      const query = channel ? `?channel=${encodeURIComponent(channel)}` : ''
      await request(
        'DELETE',
        `/messages/${encodeURIComponent(messageKey)}${query}`,
        undefined,
        true
      )
    },
    async me() {
      const { status, json } = await request('GET', '/me', undefined, true)
      if (!isMe(json)) throw unreadable(status)
      return json
    },
  }
}
