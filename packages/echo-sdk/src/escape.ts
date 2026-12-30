/**
 * Words from somewhere else, made safe to put where Echo reads marks. It follows Echo's own reader
 * (`packages/shared/src/messages/` in Echo's repository), and Echo's tests hold the two together.
 */

const TOKEN = /(?<!<)<+@(?:([^<>\s]{1,320})>)?/g
const NAMED = /\[((?:\\[^\n]|[^[\]\\\n])+)\]\((https?:\/\/(?:[^\s<>()]|\([^\s<>()]*\))+)\)/iy
const ADDRESS = /(?<![\p{L}\p{N}@/.])(?:https?:\/\/|www\.)[^\s<>"]+/giu

/** `<@…>` as only words. Every `<` before the `@` goes, or taking one token apart would leave another. */
const withoutTokens = (text: string) => text.replace(TOKEN, (_, name?: string) => `@${name ?? ''}`)

/** Without the marks that end a sentence rather than an address. */
function trimEnd(address: string): string {
  let end = address.length
  for (; end > 0; end--) {
    const last = address.charAt(end - 1)
    if (/[.,;:!?'"*_~\]}>]/.test(last)) continue
    const kept = address.slice(0, end)
    if (last === ')' && kept.split(')').length > kept.split('(').length) continue
    break
  }
  return address.slice(0, end)
}

const hostOf = (address: string): string => {
  try {
    return new URL(/^www\./i.test(address) ? `https://${address}` : address).host
  } catch {
    return ''
  }
}

/** The web addresses in a line: where each starts and ends. */
function addresses(line: string): { from: number; to: number; host: string }[] {
  return [...line.matchAll(ADDRESS)].flatMap(match => {
    const address = trimEnd(match[0])
    const host = hostOf(address)
    if (!host || (/^www\./i.test(address) && !/^www\.[^.]+\.[^.]+/i.test(host))) return []
    return [{ from: match.index, to: match.index + address.length, host }]
  })
}

/** Echo would read a link with words of its own at `at`. */
function namedLinkAt(line: string, at: number): boolean {
  NAMED.lastIndex = at
  const found = NAMED.exec(line)
  if (!found) return false
  const words = (found[1] ?? '').replace(/\\([[\]\\])/g, '$1')
  const href = found[2] ?? ''
  const host = hostOf(href)
  if (!words.trim() || !host) return false
  return addresses(words).every(address => address.host === host)
}

const marked = (text: string) => text.replace(/[*_~`\\]/g, '\\$&')

function escapeLine(line: string): string {
  let out = ''
  let from = 0
  for (const address of addresses(line)) {
    const kept = line.slice(address.from, address.to)
    // An address stays whole, or it would no longer be a link. One with a mark that counts inside it is
    // escaped like any words.
    if (/[`\\]/.test(kept)) continue
    out += marked(line.slice(from, address.from)) + kept
    from = address.to
  }
  out += marked(line.slice(from))
  // `[words](address)` is shown as typed. From the end, so that each is asked as it will be read.
  for (let at = out.lastIndexOf('['); at >= 0; at = at > 0 ? out.lastIndexOf('[', at - 1) : -1) {
    if (namedLinkAt(out, at)) out = `${out.slice(0, at)}\\${out.slice(at)}`
  }
  // So that a line is not read as a list or a quote.
  return out.replace(/^(?=(?:>(?: |$)|[-•] ))/, '\\').replace(/^(\d{1,3})(?=\. )/, '$1\\')
}

/**
 * Words to be shown exactly as they are, for `text` (of a post or a card): no formatting, no link with
 * other words, and nobody mentioned. Do not use it on titles, fields or labels, which read no marks.
 */
// biome-ignore lint/suspicious/noShadowRestrictedNames: its name in this package's contract
export function escape(words: string): string {
  return withoutTokens(words.replace(/\r\n?/g, '\n')).split('\n').map(escapeLine).join('\n')
}
