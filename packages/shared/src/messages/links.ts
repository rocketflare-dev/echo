export type TextPart = { text: string; href?: string }

/** Closing marks that end a sentence, not an address; a `)` stays when the address opened it. */
function trimEnd(address: string): string {
  let end = address.length
  for (; end > 0; end--) {
    const last = address[end - 1] as string
    if (/[.,;:!?'"*_~\]}>]/.test(last)) continue
    const kept = address.slice(0, end)
    if (last === ')' && kept.split(')').length > kept.split('(').length) continue
    break
  }
  return address.slice(0, end)
}

/** Text cut at its web addresses. Only `http`, `https` and `www.` ever become a link. */
export function splitLinks(text: string): TextPart[] {
  const parts: TextPart[] = []
  let from = 0
  for (const match of text.matchAll(/(?<![\p{L}\p{N}@/.])(?:https?:\/\/|www\.)[^\s<>"]+/giu)) {
    const address = trimEnd(match[0])
    const href = /^www\./i.test(address) ? `https://${address}` : address
    const host = URL.canParse(href) ? new URL(href).hostname : ''
    if (!host || (/^www\./i.test(address) && !/^www\.[^.]+\.[^.]+/i.test(host))) continue
    if (match.index > from) parts.push({ text: text.slice(from, match.index) })
    parts.push({ text: address, href })
    from = match.index + address.length
  }
  if (from < text.length) parts.push({ text: text.slice(from) })
  return parts
}

// ---- Links with words of their own: `[words](https://example.com)` --------------------------------

const NAMED = /\[((?:\\[^\n]|[^[\]\\\n])+)\]\((https?:\/\/(?:[^\s<>()]|\([^\s<>()]*\))+)\)/iy

/**
 * An address a link may lead to, as it is written in a message, or `null`. Only `http` and `https`; one
 * typed without either is taken for `https`.
 */
export function linkAddress(typed: string): string | null {
  const text = typed.trim()
  const address = /^[a-z][a-z\d+.-]*:(?!\d)/i.test(text) ? text : `https://${text}`
  if (!text || /\s/.test(text) || !/^https?:\/\//i.test(address) || !URL.canParse(address))
    return null
  // A host with neither a dot nor a port is a word, unless it was written as an address.
  if (address !== text && !/[.:]/.test(new URL(address).host)) return null
  // Brackets in pairs can stay: `/wiki/A_(b)`.
  if (/^(?:[^<>()]|\([^<>()]*\))+$/.test(address)) return address
  return address.replace(/[()<>]/g, sign => `%${sign.charCodeAt(0).toString(16).toUpperCase()}`)
}

/** Words that are an address themselves must lead there: nobody is shown one and sent to another. */
export function mayName(words: string, address: string): boolean {
  if (!words.trim() || !URL.canParse(address)) return false
  const { host } = new URL(address)
  return splitLinks(words).every(part => !part.href || new URL(part.href).host === host)
}

/** The link that starts at `at`, and how much of the text it takes; `null` where there is none. */
export function namedLinkAt(
  text: string,
  at: number
): { text: string; href: string; length: number } | null {
  NAMED.lastIndex = at
  const found = NAMED.exec(text)
  if (!found) return null
  const words = (found[1] as string).replace(/\\([[\]\\])/g, '$1')
  const href = found[2] as string
  return mayName(words, href) ? { text: words, href, length: found[0].length } : null
}

export const writeNamedLink = (words: string, address: string) =>
  `[${words.replace(/[[\]\\]/g, '\\$&')}](${address})`
