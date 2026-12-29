/** What a tapped notification opens. Pure. */

export interface Opened {
  tenantId: string
  /** A page of the web app, or the native screen in its place. */
  path: string
}

/**
 * Its `url` is `openMessagePath`'s, `/open/<workspace>?to=<path>`. Another app on the phone can start this one with a
 * made-up one, so anything else is nothing, and the path is only ever followed as a link in a message is.
 */
export function openedOf(url: string): Opened | null {
  const [, tenantId, query] = /^\/open\/([0-9a-f-]{36})\?(.+)$/i.exec(url) ?? []
  const path = new URLSearchParams(query).get('to')
  return tenantId && path && /^\/(?![/\\])/.test(path) ? { tenantId, path } : null
}

/** Open it now, change workspace first, or drop it: it is for a workspace they have left. */
export function nextStep(
  { tenantId }: Opened,
  now: { tenantId: string | undefined; tenantIds: readonly string[] }
): 'open' | 'change' | 'drop' {
  if (tenantId === now.tenantId) return 'open'
  return now.tenantIds.includes(tenantId) ? 'change' : 'drop'
}
