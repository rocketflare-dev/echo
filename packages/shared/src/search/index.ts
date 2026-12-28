/**
 * Search: contracts. Results are served by the kit (`GET /api/search`), from the `searchLists` the
 * `messaging` domain declares. The phone app asks `GET /api/global-search` (`./phone.ts`).
 *
 * | Kind      | Matched on                                              | Opens                      |
 * |-----------|---------------------------------------------------------|----------------------------|
 * | `channel` | name, of public channels and those the caller is in     | the channel                |
 * | `person`  | name and email, of the workspace's members              | a direct message with them |
 * | `message` | words and meaning, through the kit's knowledge index    | the message itself         |
 * | `file`    | name                                                    | the message it is in       |
 *
 * - Nothing from a private channel or direct message reaches someone who is not in it now, whatever
 *   their role: not a result, a count or a name
 * - Each thread (an original message and its replies) is one document of the index, `domain: 'messaging'`,
 *   with no owner: `source` `threadSource(channelId)`, `externalId` the original's id. A public channel's
 *   is `visibility: 'tenant'`; any other's is `'groups'`, with the channel's own group
 * - `messaging_messages.index_due_rev` marks a thread whose document is behind; migrated rows start
 *   marked, so what was said before search existed is indexed too
 * - A result is checked against the messages themselves, so a deleted message is never shown, even
 *   before its document is rebuilt
 */
/** The domain's id, written out: a contract outside a domain's folder does not import the domain. */
const MESSAGING_ID = 'messaging'
/** What every thread's `source` starts with: document results leave these out. */
export const THREAD_SOURCE_PREFIX = `${MESSAGING_ID}:`

/** `person` is the kit's own kind, answered by Echo (`src/kit.ts`). */
export const SEARCH_KINDS = {
  channel: `${MESSAGING_ID}.channel`,
  person: 'person',
  message: `${MESSAGING_ID}.message`,
  file: `${MESSAGING_ID}.file`,
} as const

/** A channel's id begins with one of these. The files of private conversations are under the prefix too (`files/knowledge.ts`). */
export const THREAD_SOURCE_PREFIXES = [...'0123456789abcdef'].map(
  digit => `${THREAD_SOURCE_PREFIX}${digit}`
)

export const threadSource = (channelId: string) => `${THREAD_SOURCE_PREFIX}${channelId}`

export const channelHref = (channelId: string) => `/channels/${channelId}`

/** A message in its channel, or in its thread for a reply. */
export function messageHref(message: { channelId: string; rootId: string | null; seq: number }) {
  const query = new URLSearchParams({
    ...(message.rootId && { thread: message.rootId }),
    message: String(message.seq),
  })
  return `${channelHref(message.channelId)}?${query}`
}

/** Opens the direct message with this person, starting it if there is none. */
export const personHref = (userId: string) => `/channels?with=${userId}`
