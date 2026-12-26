/** Where a link goes: a native screen, a web screen, the system browser, or nowhere. */
import { isSameOriginPath } from '@rocketflare/kit-contracts/identity/auth'
import { RETURN_PATH } from '../contracts/return-link'
import type { MobileConfig } from './config'

export type LinkTarget =
  | { to: 'native'; href: string }
  | { to: 'web'; path: string }
  | { to: 'browser'; url: string }
  | { to: 'nowhere' }

type Links = Pick<MobileConfig, 'origin' | 'nativeRoutes'>

/** Text in a page may come from anyone, so a link never opens another app by a scheme of its own. */
const OUTSIDE = new Set(['http:', 'https:', 'mailto:', 'tel:', 'sms:'])

export function routeLink(link: string, { origin, nativeRoutes }: Links): LinkTarget {
  let url: URL
  try {
    url = new URL(link, origin)
  } catch {
    return { to: 'nowhere' }
  }
  if (isOwnPage(url.href, origin)) {
    const href = nativeHref(url, nativeRoutes)
    return href
      ? { to: 'native', href }
      : { to: 'web', path: safePath(`${url.pathname}${url.search}${url.hash}`) }
  }
  return OUTSIDE.has(url.protocol) ? { to: 'browser', url: url.href } : { to: 'nowhere' }
}

/** Compares origins, never prefixes: `https://app.example.com.evil.test` starts with ours. */
export function isOwnPage(url: string, origin: string): boolean {
  try {
    return new URL(url).origin === new URL(origin).origin
  } catch {
    return false
  }
}

/** A path from outside the app (a deep link, a notification), or `/` when it would leave the origin. */
export const safePath = (path: unknown): string =>
  typeof path === 'string' && isSameOriginPath(path) ? path : '/'

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** One `nativeRoutes` key as a regular expression's source, for here and for the page's script. */
export const routePattern = (route: string): string =>
  `^${route
    .split('/')
    .map(part => (part.startsWith(':') ? '([^/]+)' : literal(part)))
    .join('/')}/?$`

/** A path's three parts, the last two with their `?` and `#`, or empty. */
function split(path: string) {
  const [, pathname = '', search = '', hash = ''] = /^([^?#]*)(\?[^#]*)?(#.*)?$/s.exec(path) ?? []
  return { pathname, search, hash }
}

/** The first route a path matches: its target filled in, and the names the path gave a value. */
function matchRoute(path: string, routes: MobileConfig['nativeRoutes']) {
  for (const [route, target] of Object.entries(routes)) {
    const match = new RegExp(routePattern(route)).exec(path)
    if (!match) continue
    const names = route.split('/').filter(part => part.startsWith(':'))
    const values = new Map(names.map((name, i) => [name, match[i + 1] ?? '']))
    const fill = (text: string) => text.replace(/:[A-Za-z]\w*/g, name => values.get(name) ?? name)
    const { pathname, search, hash } = split(target)
    // `&` and `+` are plain characters in a path, and would add to a query or change it.
    const query = search.replace(/:[A-Za-z]\w*/g, name =>
      fill(name).replace(/[&+]/g, encodeURIComponent)
    )
    return { href: `${fill(pathname)}${query}${fill(hash)}`, names: names.map(n => n.slice(1)) }
  }
  return null
}

/**
 * Adds a link's query to a target, which may hold one: what the target says itself stays. For a native
 * screen (`fromPath`: the names its path gave) each name is a route parameter, so a name from the path is
 * dropped too, a repeated one counts once, the first, and the router's own (`__…`, `#`) never pass.
 */
function addQuery(href: string, query: string, fromPath?: readonly string[]): string {
  const { pathname, search, hash } = split(href)
  const taken = new Set([...new URLSearchParams(search).keys(), ...(fromPath ?? [])])
  const added = query
    .slice(1)
    .split('&')
    .filter(part => {
      const [name] = new URLSearchParams(`?${part}`).keys()
      if (!name || taken.has(name)) return false
      if (fromPath) {
        if (/^(__|#)/.test(name)) return false
        taken.add(name)
      }
      return true
    })
  const all = [search.slice(1), ...added].filter(Boolean).join('&')
  return `${pathname}${all && `?${all}`}${hash}`
}

/** The native screen for a page, with the page's query. Its hash is dropped: it names a place in the page. */
function nativeHref(page: URL, routes: MobileConfig['nativeRoutes']): string | null {
  const found = matchRoute(page.pathname, routes)
  return found && addQuery(found.href, page.search, found.names)
}

/** A link that started the app comes before anything is there to hear it. */
let waiting: string | null = null
let listener: ((link: string) => void) | null = null

export function onReturnLink(next: (link: string) => void): () => void {
  listener = next
  if (waiting) next(waiting)
  waiting = null
  return () => {
    listener = null
  }
}

/**
 * For the app's `+native-intent`: the sign-in return link belongs to the engine (`onReturnLink`).
 * The router must never see it, or it shows the one-time code on a "not found" page.
 */
export function claimReturnLink(path: string, scheme: string): string | null {
  try {
    const url = new URL(path, `${scheme}://app`)
    const mine = url.protocol === `${scheme}:`
    if (
      url.pathname === RETURN_PATH ||
      (mine && (url.hostname === 'auth' || /^\/+auth\/?$/.test(url.pathname)))
    ) {
      if (listener) listener(url.href)
      else waiting = url.href
      return null
    }
  } catch {
    return '/'
  }
  return path
}

/**
 * For the app's `+native-intent`: the screen for a link that opened the app, `acme://documents/7` or
 * `acme:t/7`. Null for the sign-in return link. Anyone can send such a link, so it names a page of the
 * web app, or the native screen in its place, and never another screen by its own address.
 */
export function openedBy(
  link: string,
  config: Pick<MobileConfig, 'origin' | 'nativeRoutes' | 'scheme' | 'appLinks'>
): string | null {
  const { scheme, appLinks = {} } = config
  const own = claimReturnLink(link, scheme)
  if (own === null) return null
  const web = own.replace(new RegExp(`^${literal(scheme)}:/*`, 'i'), '/')
  const path = safePath(web)
  const { pathname, search, hash } = split(path)
  const short = matchRoute(pathname, appLinks)
  const target = routeLink(short ? `${addQuery(short.href, search)}${hash}` : path, config)
  if (target.to === 'native') return target.href
  if (target.to !== 'web' || target.path === '/') return '/'
  return `/web?path=${encodeURIComponent(target.path)}`
}
