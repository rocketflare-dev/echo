/** Who is signed in. One cookie session, made in the system browser and shared with the web screens. */
import { nativeSignInRoute, redeemNativeSignInRoute } from '@rocketflare/kit-contracts/routes/auth'
import {
  getSessionRoute,
  logoutRoute,
  selectTenantRoute,
} from '@rocketflare/kit-contracts/routes/session'
import { useQueryClient } from '@tanstack/react-query'
import * as Crypto from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import * as WebBrowser from 'expo-web-browser'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useState } from 'react'
import { AppState } from 'react-native'
import { returnLinkOf } from '../contracts/return-link'
import { createApi, type MobileApi } from './api'
import { type MobileConfig, SAVED_FOR_DAYS } from './config'
import { dropCookies } from './cookies'
import { onReturnLink } from './links'
import { deviceCipher, deviceFiles, ON_THIS_PHONE } from './saved/device'
import { createSavedStore, type Saved } from './saved/store'
import { createSessionKeeper, type SessionKeeper, type SessionState } from './session-keeper'
import { createSignIn, type SignInState } from './sign-in'
import { useWebCache } from './web-cache'

/** Where a sign-in that has not come back yet is kept. */
const PENDING = 'mobile.sign-in'
/** The first answer decides what opens, so it is not waited for as long as others. */
const SESSION_TIMEOUT_MS = 8000
/** How often to look whether the connection is back. */
const LOOK_MS = 10_000
const MAX_SAVED_BYTES = 10_000_000

interface MobileContext {
  config: MobileConfig
  api: MobileApi
  state: SessionState
  /** What was saved shows, and nothing can be sent. */
  offline: boolean
  /** What this person saved in this organisation. */
  saved: Saved | null
  refresh(): Promise<boolean>
  confirm(): Promise<boolean>
  /** How it goes is in `signingIn`, whose end may come after the browser was closed. */
  signIn(): Promise<void>
  signingIn: SignInState
  signOut(): Promise<void>
  selectTenant(tenantId: string): Promise<void>
}

const Context = createContext<MobileContext | null>(null)

export function useMobile(): MobileContext {
  const value = useContext(Context)
  if (!value) throw new Error('This belongs inside <MobileRoot>')
  return value
}

/** The signed-in person and their organisation, for the app's own screens. */
export function useSession() {
  const { state, offline, signOut, selectTenant } = useMobile()
  if (state.status !== 'signed-in') throw new Error('Nobody is signed in')
  const { user, tenant, tenants } = state.session
  return { user, tenant, tenants, offline, signOut, selectTenant }
}

const handoffCrypto = {
  randomBytes: Crypto.getRandomBytes,
  sha256: (text: string) =>
    Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, {
      encoding: Crypto.CryptoEncoding.BASE64,
    }),
}

export function SessionProvider({
  config,
  children,
}: {
  config: MobileConfig
  children: ReactNode
}) {
  const queries = useQueryClient()
  const webCache = useWebCache()
  const [state, setState] = useState<SessionState>({ status: 'loading' })
  const { origin, scheme, verifiedOrigins, savedForDays = SAVED_FOR_DAYS } = config
  const signedIn = state.status === 'signed-in' ? state : null
  const offline = signedIn?.offline ?? false
  const saved = signedIn?.saved ?? null

  const { api, keeper } = useMemo(() => {
    const ref: { keeper?: SessionKeeper } = {}
    const idle = { refused() {}, offline() {}, answered() {} }
    const api = createApi(origin, () => ref.keeper?.watch() ?? idle)
    const maxAgeMs = savedForDays * 86_400_000
    const keeper = createSessionKeeper({
      origin,
      maxAgeMs,
      store: createSavedStore({
        files: deviceFiles,
        cipher: deviceCipher(),
        maxAgeMs,
        maxBytes: MAX_SAVED_BYTES,
      }),
      server: {
        session: () => api.call(getSessionRoute, { timeoutMs: SESSION_TIMEOUT_MS }),
        selectTenant: tenantId => api.call(selectTenantRoute, { body: { tenantId } }),
        // Its answer may be empty.
        logout: () => api.request(logoutRoute.path, { method: logoutRoute.method }),
        dropCookies,
      },
      show: setState,
      clear: () => queries.clear(),
      emptyWebCache: webCache.empty,
      back: () => void queries.invalidateQueries(),
    })
    ref.keeper = keeper
    return { api, keeper }
  }, [origin, savedForDays, queries, webCache.empty])

  // The server may have ended the session, or a membership, while the app was away.
  useEffect(() => {
    keeper.refresh()
    const sub = AppState.addEventListener('change', now => {
      if (now === 'active') keeper.refresh()
    })
    return () => sub.remove()
  }, [keeper])

  useEffect(() => {
    if (!offline) return
    const look = setInterval(() => {
      if (AppState.currentState === 'active') keeper.refresh()
    }, LOOK_MS)
    return () => clearInterval(look)
  }, [offline, keeper])

  const [signingIn, setSigningIn] = useState<SignInState>({ busy: false, problem: null })
  const browser = useMemo(
    () =>
      createSignIn({
        origin,
        crypto: handoffCrypto,
        keep: {
          read: () => SecureStore.getItemAsync(PENDING, ON_THIS_PHONE),
          write: text => SecureStore.setItemAsync(PENDING, text, ON_THIS_PHONE),
          drop: () => SecureStore.deleteItemAsync(PENDING, ON_THIS_PHONE),
        },
        async open(handoff) {
          const redirect = returnLinkOf({ scheme, origin, verifiedOrigins })
          const query = new URLSearchParams({ redirect_uri: redirect, ...handoff })
          const url = `${origin}${nativeSignInRoute.path}?${query}`
          const result = await WebBrowser.openAuthSessionAsync(url, redirect, {
            preferUniversalLinks: true,
          })
          return result.type === 'success' ? result.url : null
        },
        async redeem(code, verifier) {
          // The session is in the answer's cookie, which the phone keeps by itself.
          await api.call(redeemNativeSignInRoute, { body: { code, verifier } })
          await keeper.arrived()
        },
        show: setSigningIn,
      }),
    [api, origin, scheme, verifiedOrigins, keeper]
  )
  useEffect(() => onReturnLink(browser.returned), [browser])
  // A link nobody waited for is no news to somebody who is in.
  useEffect(() => {
    if (signedIn && signingIn.problem) setSigningIn({ busy: false, problem: null })
  }, [signedIn, signingIn])

  const value = useMemo(
    () => ({
      config,
      api,
      state,
      offline,
      saved,
      signIn: browser.start,
      signingIn,
      refresh: keeper.refresh,
      confirm: keeper.confirm,
      signOut: keeper.signOut,
      selectTenant: keeper.selectTenant,
    }),
    [config, api, state, offline, saved, browser, signingIn, keeper]
  )
  return (
    <Context value={value}>
      {children}
      {webCache.view}
    </Context>
  )
}
