/**
 * A link to a channel in a message: `[#general](https://…/channels/<id>)`, an ordinary link with words of its own.
 * So search, notifications, Echo and phones installed before it read it with nothing new to know.
 */
const PATH = /^\/channels\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const channelHref = (id: string) => `${window.location.origin}/channels/${id}`

/** Where in this app the link leads, if these words and address are a channel's; else `null`. */
export function channelPath(words: string, href: string | undefined): string | null {
  if (!href || !words.startsWith('#') || !URL.canParse(href)) return null
  const { origin, pathname, search, hash } = new URL(href)
  return origin === window.location.origin && PATH.test(pathname) && !search && !hash
    ? pathname
    : null
}
