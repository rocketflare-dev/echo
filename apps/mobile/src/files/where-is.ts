/** A path on this server, or an address elsewhere. */
export function whereIs(url: string, origin: string): { path?: string; elsewhere?: string } | null {
  try {
    const at = new URL(url, origin)
    if (at.origin === new URL(origin).origin) return { path: at.pathname + at.search }
    return at.protocol === 'https:' ? { elsewhere: at.href } : null
  } catch {
    return null
  }
}
