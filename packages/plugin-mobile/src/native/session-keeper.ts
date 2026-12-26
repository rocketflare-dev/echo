/**
 * Who is signed in, and what may be read of what was saved. The server decides whenever it can be
 * reached; without it, the last answer it gave holds until that is too old.
 *
 * `turn` counts the moments when who is signed in may have changed. An answer to a question from an
 * earlier turn is about somebody else, or another organisation, and is dropped.
 */
import {
  type SessionResponse,
  sessionResponseSchema,
} from '@rocketflare/kit-contracts/identity/auth'
import { z } from 'zod'
import { ApiError, messageOf, OfflineError, type Watch } from './errors'
import type { Saved, SavedStore, Scope } from './saved/store'

export type SessionState =
  | { status: 'loading' }
  | { status: 'unreachable'; message: string }
  | { status: 'signed-out' }
  | SignedIn

export interface SignedIn {
  status: 'signed-in'
  session: SessionResponse
  /** Null without an organisation: there is nothing to save. */
  saved: Saved | null
  /** The server cannot be reached: what is shown was saved, and nothing can be sent. */
  offline: boolean
}

export interface SessionServer {
  session(): Promise<SessionResponse>
  selectTenant(tenantId: string): Promise<SessionResponse>
  logout(): Promise<unknown>
  /** Drops the phone's copy of the session, whether or not the server heard. */
  dropCookies(): Promise<void>
}

export interface KeeperOptions {
  origin: string
  server: SessionServer
  store: SavedStore
  maxAgeMs: number
  show(state: SessionState): void
  /** Forget all that was loaded: it belongs to who was here before. */
  clear(): void
  /** Deletes the files web pages left on the phone. Rejects when they may still be there. */
  emptyWebCache(): Promise<void>
  /** The connection is back: load again what is on screen. */
  back(): void
  now?(): number
}

const PERSON = 'session'
const WEB = 'web'
const holderSchema = z.object({ user: z.string(), tenants: z.array(z.string()) })
/** Long enough for one screen's requests to share one question to the server. */
const GATHER_MS = 300

export const identityOf = ({ user, tenant }: SessionResponse) => `${user.id}:${tenant?.id ?? ''}`

export type SessionKeeper = ReturnType<typeof createSessionKeeper>

export function createSessionKeeper(options: KeeperOptions) {
  const { origin, server, store, maxAgeMs, clear, emptyWebCache, back, now = Date.now } = options
  let turn = 0
  let state: SessionState = { status: 'loading' }
  /** When the server last said who this is. */
  let confirmedAt = 0
  let asking = 0
  let gathered: Promise<boolean> | null = null
  /** Who the web cache was last made ready for. */
  let webHolder: string | null = null

  const show = (next: SessionState) => {
    state = next
    options.show(next)
  }
  const current = () => (state.status === 'signed-in' ? state : null)

  const scopeOf = (session: SessionResponse, tenantId: string): Scope => ({
    origin,
    userId: session.user.id,
    tenantId,
  })
  const openFor = (session: SessionResponse) =>
    session.tenant ? store.open(scopeOf(session, session.tenant.id)) : null

  /** Close what the last person or organisation had open, before anything of the next is shown. */
  function leave() {
    turn++
    current()?.saved?.close()
    clear()
  }

  /**
   * Whose files the web view may hold is written down only once anybody else's are gone. So a
   * removal is found at the next start too, and so is an emptying that was cut short.
   */
  async function holdWebCache({ user, tenants }: SessionResponse) {
    const holder = { user: user.id, tenants: tenants.map(t => t.id) }
    const mark = JSON.stringify(holder)
    if (mark === webHolder) return
    webHolder = mark
    const person = store.person(origin)
    const held = (await person.read(WEB, holderSchema))?.value
    const allowed =
      held?.user === holder.user && held.tenants.every(id => holder.tenants.includes(id))
    try {
      if (!allowed) await emptyWebCache()
      if (webHolder === mark) await person.write(WEB, holder)
    } catch {
      if (webHolder === mark) webHolder = null
    }
  }

  function settle(session: SessionResponse) {
    const was = current()
    const same = was !== null && identityOf(was.session) === identityOf(session)
    if (!same) leave()
    confirmedAt = now()
    const mine = session.tenants.map(t => scopeOf(session, t.id))
    store.keepOnly(origin, mine)
    const person = store.person(origin)
    if (session.tenant) person.write(PERSON, session)
    else person.remove(PERSON)
    holdWebCache(session)
    const unchanged = same && JSON.stringify(was.session) === JSON.stringify(session)
    if (unchanged && !was.offline) return
    const saved = same ? was.saved : openFor(session)
    show({ status: 'signed-in', session, saved, offline: false })
    if (same && was.offline) back()
  }

  /** `next` is what the person sees: signed out, or too long without the server. */
  async function forget(next: SessionState = { status: 'signed-out' }) {
    leave()
    show(next)
    webHolder = null
    // Failing here is made good at the next sign-in, which finds no holder.
    emptyWebCache().catch(() => {})
    await store.wipe()
  }

  async function lost() {
    const was = current()
    const tooOld = (at: number) => now() < at || now() - at > maxAgeMs
    if (was) {
      if (tooOld(confirmedAt)) await forget(unreachable(new OfflineError()))
      else if (!was.offline) show({ ...was, offline: true })
      return
    }
    if (state.status === 'signed-out') return
    const at = turn
    const last = await store.person(origin).read(PERSON, sessionResponseSchema)
    if (at !== turn || current()) return
    if (!last || tooOld(last.at.getTime())) return show(unreachable(new OfflineError()))
    leave()
    confirmedAt = last.at.getTime()
    show({
      status: 'signed-in',
      session: last.value,
      saved: openFor(last.value),
      offline: true,
    })
  }

  /** Ask the server who this is. True when it said, and it is who it was. */
  async function refresh(): Promise<boolean> {
    const at = turn
    asking++
    try {
      const session = await server.session()
      if (at !== turn) return false
      settle(session)
      return at === turn
    } catch (error) {
      if (at !== turn) return false
      if (error instanceof ApiError && error.status === 401) await forget()
      else if (error instanceof OfflineError) await lost()
      // The server is there but unwell. Someone already in stays in.
      else if (!current()) show(unreachable(error))
      return false
    } finally {
      asking--
    }
  }

  return {
    refresh,

    /**
     * For an answer about to be saved: a page of the web app can change who is signed in without
     * the app hearing of it, so ask, after the answer came, whether it is still who it was.
     */
    confirm(): Promise<boolean> {
      gathered ??= new Promise(resolve => setTimeout(resolve, GATHER_MS)).then(() => {
        gathered = null
        return refresh()
      })
      return gathered
    },

    /** For each request the app makes: call it as the request leaves. */
    watch(): Watch {
      const at = turn
      return {
        refused: () => {
          if (at === turn && current()) forget()
        },
        offline: () => {
          if (at === turn && current()) lost()
        },
        answered: () => {
          if (at === turn && current()?.offline && asking === 0) refresh()
        },
      }
    },

    /** Somebody has just signed in. */
    async arrived() {
      turn++
      await refresh()
    },

    async selectTenant(tenantId: string) {
      const at = ++turn
      const session = await server.selectTenant(tenantId)
      if (at === turn) settle(session)
    },

    /**
     * Without a connection the server cannot end the session, but its cookie and all that was saved
     * leave the phone.
     */
    async signOut() {
      turn++
      // First, so that a phone switched off half way has nothing left to show.
      await store.wipe()
      try {
        await server.logout()
      } catch (error) {
        const ended = error instanceof ApiError && error.status === 401
        if (!ended && !(error instanceof OfflineError)) throw error
      }
      try {
        await server.dropCookies()
      } finally {
        await forget()
      }
    },
  }
}

const unreachable = (error: unknown): SessionState => ({
  status: 'unreachable',
  message: messageOf(error),
})
