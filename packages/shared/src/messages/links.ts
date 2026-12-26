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
